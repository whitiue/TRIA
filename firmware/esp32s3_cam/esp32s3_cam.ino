/*
 * TRIA — Firmware mínimo de conexión y streaming MJPEG para ESP32-S3-CAM
 * (Solo cámara: sin modelos de IA ni entrenamiento en el microcontrolador)
 *
 * Ajustes recomendados en Arduino IDE (Herramientas):
 *   - Placa:            ESP32S3 Dev Module
 *   - USB CDC On Boot:  Enabled  (para ver el Monitor Serial por el puerto USB-C)
 *   - PSRAM:            OPI PSRAM  (crítico en ESP32-S3-WROOM N8R8 / N16R8)
 *   - Flash Mode:       QIO 80MHz
 *   - Partition Scheme: Huge APP (3MB No OTA/1MB SPIFFS) o Default 4MB
 *
 * Endpoints HTTP:
 *   - http://<IP>/           -> Vista de prueba en navegador
 *   - http://<IP>/health     -> Estado JSON (sensor, PSRAM, IP)
 *   - http://<IP>/capture    -> Captura JPEG única
 *   - http://<IP>:81/stream  -> Stream MJPEG continuo para TRIA
 */

#include <Arduino.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <WiFi.h>
#include "esp_camera.h"
#include "esp_http_server.h"
#include "camera_config.h"

#define PART_BOUNDARY "123456789000000000000987654321"
static const char* STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char* STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char* STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\nX-Timestamp: %lu\r\n\r\n";

static httpd_handle_t control_httpd = nullptr;
static httpd_handle_t stream_httpd = nullptr;
static Preferences wifi_prefs;
static bool camera_ready = false;
static uint16_t sensor_pid = 0;
static const char* active_profile = "ninguno";
static String active_mode = "init";
static String active_ip = "0.0.0.0";
static String active_ssid = "";

// Pines de LEDs en DFRobot ESP32-S3 AI Camera (DFR1154)
static constexpr int ONBOARD_LED_PIN = 3;
static constexpr int IR_LED_PIN = 47;
static bool leds_enabled = true;

static void set_leds(bool on) {
  leds_enabled = on;
  gpio_reset_pin(static_cast<gpio_num_t>(ONBOARD_LED_PIN));
  pinMode(ONBOARD_LED_PIN, OUTPUT);
  digitalWrite(ONBOARD_LED_PIN, on ? HIGH : LOW);

  if (strstr(active_profile, "DFR1154") != nullptr) {
    gpio_reset_pin(static_cast<gpio_num_t>(IR_LED_PIN));
    pinMode(IR_LED_PIN, OUTPUT);
    digitalWrite(IR_LED_PIN, on ? HIGH : LOW);
  }
  Serial.printf("[LED] GPIO %d = %s | GPIO %d (IR) = %s\n",
                ONBOARD_LED_PIN, on ? "HIGH" : "LOW",
                IR_LED_PIN, on ? "HIGH" : "LOW");
}

static void send_cors_headers(httpd_req_t* req) {
  httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  httpd_resp_set_hdr(req, "Access-Control-Allow-Headers", "Content-Type");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store, no-cache, must-revalidate");
}

static String json_escape(const String& raw) {
  String out;
  out.reserve(raw.length() + 4);
  for (size_t i = 0; i < raw.length(); ++i) {
    char c = raw[i];
    if (c == '"' || c == '\\') {
      out += '\\';
      out += c;
    } else if (c >= 0x20) {
      out += c;
    }
  }
  return out;
}

static String extract_json_field(const String& body, const char* key) {
  String pattern = String("\"") + key + "\"";
  int key_idx = body.indexOf(pattern);
  if (key_idx < 0) return "";
  int colon = body.indexOf(':', key_idx + pattern.length());
  if (colon < 0) return "";
  int q1 = body.indexOf('"', colon + 1);
  if (q1 < 0) return "";
  String value;
  for (int i = q1 + 1; i < (int)body.length(); ++i) {
    char c = body[i];
    if (c == '\\' && i + 1 < (int)body.length()) {
      value += body[++i];
    } else if (c == '"') {
      return value;
    } else {
      value += c;
    }
  }
  return "";
}

static bool connect_sta_with_timeout(const String& ssid, const String& password, uint32_t timeout_ms = 12000) {
  if (ssid.length() == 0) return false;
  Serial.printf("[WIFI] Conectando a '%s'...\n", ssid.c_str());
  WiFi.begin(ssid.c_str(), password.c_str());
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < timeout_ms) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();
  return WiFi.status() == WL_CONNECTED;
}

static esp_err_t index_handler(httpd_req_t* req) {
  send_cors_headers(req);
  httpd_resp_set_type(req, "text/html; charset=utf-8");

  String html = "<!doctype html><html><head><meta charset='utf-8'>"
                "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                "<title>TRIA - ESP32-S3-CAM</title>"
                "<style>body{font-family:sans-serif;background:#0f172a;color:#e2e8f0;text-align:center;padding:24px}"
                "img{max-width:100%;border-radius:12px;border:2px solid #38bdf8;background:#020617}"
                "code{background:#1e293b;padding:4px 8px;border-radius:6px}"
                "button{background:#0284c7;color:#fff;border:0;padding:8px 14px;border-radius:8px;cursor:pointer;margin:8px}</style></head><body>"
                "<h2>TRIA · Prueba de cámara ESP32-S3</h2>"
                "<p>Modo: <b>" + active_mode + "</b> · PSRAM: <b>" +
                String(psramFound() ? "OK" : "NO DETECTADA") + "</b></p>"
                "<p>Stream MJPEG: <code id='surl'></code></p>"
                "<p><button onclick=\"fetch('/led').then(r=>r.json()).then(d=>document.getElementById('lbtn').textContent=d.leds?'LEDs: ON':'LEDs: OFF')\" id='lbtn'>" +
                String(leds_enabled ? "LEDs: ON" : "LEDs: OFF") + "</button></p>"
                "<img id='cam' alt='Stream ESP32-S3-CAM'/>"
                "<script>const u='http://'+location.hostname+':81/stream';"
                "document.getElementById('surl').textContent=u;"
                "document.getElementById('cam').src=u;</script>"
                "</body></html>";

  return httpd_resp_send(req, html.c_str(), html.length());
}

static esp_err_t led_handler(httpd_req_t* req) {
  send_cors_headers(req);
  httpd_resp_set_type(req, "application/json");

  char query[32] = {};
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK) {
    char val[8] = {};
    if (httpd_query_key_value(query, "state", val, sizeof(val)) == ESP_OK) {
      if (strcmp(val, "on") == 0 || strcmp(val, "1") == 0) {
        set_leds(true);
      } else if (strcmp(val, "off") == 0 || strcmp(val, "0") == 0) {
        set_leds(false);
      } else {
        set_leds(!leds_enabled);
      }
    } else {
      set_leds(!leds_enabled);
    }
  } else {
    set_leds(!leds_enabled);
  }

  char json[48];
  snprintf(json, sizeof(json), "{\"leds\":%s}", leds_enabled ? "true" : "false");
  return httpd_resp_send(req, json, strlen(json));
}

static esp_err_t health_handler(httpd_req_t* req) {
  send_cors_headers(req);
  httpd_resp_set_type(req, "application/json");

  char json[384];
  snprintf(
      json,
      sizeof(json),
      "{\"ok\":%s,\"device\":\"tria-cam\",\"psram\":%s,\"psram_bytes\":%u,\"sensor_pid\":\"0x%04x\","
      "\"mode\":\"%s\",\"ip\":\"%s\",\"mdns\":\"%s.local\",\"ssid\":\"%s\",\"stream_url\":\"http://%s:81/stream\"}",
      camera_ready ? "true" : "false",
      psramFound() ? "true" : "false",
      (unsigned int)ESP.getPsramSize(),
      sensor_pid,
      active_mode.c_str(),
      active_ip.c_str(),
      MDNS_HOST,
      json_escape(active_ssid).c_str(),
      active_ip.c_str());

  return httpd_resp_send(req, json, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t options_handler(httpd_req_t* req) {
  send_cors_headers(req);
  return httpd_resp_send(req, "", 0);
}

static esp_err_t wifi_scan_handler(httpd_req_t* req) {
  send_cors_headers(req);
  httpd_resp_set_type(req, "application/json");

  int n = WiFi.scanNetworks(false, false);
  String json = "{\"networks\":[";
  bool first = true;
  for (int i = 0; i < n; ++i) {
    String ssid = WiFi.SSID(i);
    if (ssid.length() == 0) continue;
    // Evitar duplicados si hay múltiples repetidores con el mismo SSID
    bool duplicate = false;
    for (int j = 0; j < i; ++j) {
      if (WiFi.SSID(j) == ssid) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) continue;

    if (!first) json += ",";
    first = false;
    bool secure = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);
    json += "{\"ssid\":\"" + json_escape(ssid) + "\",\"rssi\":" + String(WiFi.RSSI(i)) +
            ",\"secure\":" + String(secure ? "true" : "false") + "}";
  }
  WiFi.scanDelete();
  json += "]}";
  return httpd_resp_send(req, json.c_str(), json.length());
}

static esp_err_t wifi_connect_handler(httpd_req_t* req) {
  send_cors_headers(req);
  httpd_resp_set_type(req, "application/json");

  int total_len = req->content_len;
  if (total_len <= 0 || total_len > 512) {
    httpd_resp_set_status(req, "400 Bad Request");
    return httpd_resp_sendstr(req, "{\"ok\":false,\"error\":\"Payload inválido\"}");
  }

  char buf[513] = {};
  int received = httpd_req_recv(req, buf, total_len);
  if (received <= 0) {
    httpd_resp_set_status(req, "400 Bad Request");
    return httpd_resp_sendstr(req, "{\"ok\":false,\"error\":\"No se recibió cuerpo\"}");
  }
  buf[received] = '\0';
  String body(buf);
  String ssid = extract_json_field(body, "ssid");
  String password = extract_json_field(body, "password");

  if (ssid.length() == 0) {
    httpd_resp_set_status(req, "400 Bad Request");
    return httpd_resp_sendstr(req, "{\"ok\":false,\"error\":\"El SSID es obligatorio\"}");
  }

  WiFi.mode(WIFI_AP_STA);
  if (connect_sta_with_timeout(ssid, password, 12000)) {
    wifi_prefs.begin("tria-wifi", false);
    wifi_prefs.putString("ssid", ssid);
    wifi_prefs.putString("pass", password);
    wifi_prefs.end();

    active_mode = "STA";
    active_ssid = ssid;
    active_ip = WiFi.localIP().toString();
    MDNS.end();
    MDNS.begin(MDNS_HOST);

    String resp = "{\"ok\":true,\"mode\":\"STA\",\"ip\":\"" + active_ip +
                  "\",\"mdns\":\"" + String(MDNS_HOST) + ".local\",\"ssid\":\"" +
                  json_escape(ssid) + "\",\"stream_url\":\"http://" + active_ip + ":81/stream\"}";
    return httpd_resp_send(req, resp.c_str(), resp.length());
  }

  WiFi.disconnect(false);
  httpd_resp_set_status(req, "400 Bad Request");
  return httpd_resp_sendstr(
      req,
      "{\"ok\":false,\"error\":\"No se pudo conectar. Verifica la contraseña y que sea red 2.4 GHz.\"}");
}

static esp_err_t wifi_reset_handler(httpd_req_t* req) {
  send_cors_headers(req);
  httpd_resp_set_type(req, "application/json");

  wifi_prefs.begin("tria-wifi", false);
  wifi_prefs.clear();
  wifi_prefs.end();

  WiFi.disconnect(true);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASSWORD);
  active_mode = "AP";
  active_ssid = AP_SSID;
  active_ip = WiFi.softAPIP().toString();

  String resp = "{\"ok\":true,\"mode\":\"AP\",\"ip\":\"" + active_ip + "\"}";
  return httpd_resp_send(req, resp.c_str(), resp.length());
}

static esp_err_t capture_handler(httpd_req_t* req) {
  send_cors_headers(req);
  if (!camera_ready) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Camera not initialized");
    return ESP_FAIL;
  }

  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Camera capture failed");
    return ESP_FAIL;
  }

  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
  esp_err_t res = httpd_resp_send(req, (const char*)fb->buf, fb->len);
  esp_camera_fb_return(fb);
  return res;
}

static esp_err_t stream_handler(httpd_req_t* req) {
  send_cors_headers(req);
  if (!camera_ready) {
    httpd_resp_send_err(req, HTTPD_500_INTERNAL_SERVER_ERROR, "Camera not initialized");
    return ESP_FAIL;
  }

  esp_err_t res = httpd_resp_set_type(req, STREAM_CONTENT_TYPE);
  if (res != ESP_OK) return res;

  char part_buf[128];

  while (true) {
    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println("[CAM] Error al capturar frame");
      res = ESP_FAIL;
      break;
    }

    size_t hlen = snprintf(
        part_buf,
        sizeof(part_buf),
        STREAM_PART,
        (unsigned int)fb->len,
        millis());

    res = httpd_resp_send_chunk(req, STREAM_BOUNDARY, strlen(STREAM_BOUNDARY));
    if (res == ESP_OK) {
      res = httpd_resp_send_chunk(req, part_buf, hlen);
    }
    if (res == ESP_OK) {
      res = httpd_resp_send_chunk(req, (const char*)fb->buf, fb->len);
    }

    esp_camera_fb_return(fb);

    if (res != ESP_OK) {
      break;
    }
    delay(1);
  }

  return res;
}

static bool init_camera() {
  const size_t num_profiles = sizeof(CAMERA_PROFILES) / sizeof(CAMERA_PROFILES[0]);
  const bool has_psram = psramFound();

  if (has_psram) {
    Serial.printf("[CAM] PSRAM detectada (%u bytes) -> VGA 640x480\n",
                  (unsigned int)ESP.getPsramSize());
  } else {
    Serial.println("[CAM] AVISO: PSRAM no detectada (activa 'OPI PSRAM' en Arduino IDE). Usando fallback QVGA en DRAM.");
  }

  for (size_t i = 0; i < num_profiles; i++) {
    const CameraPinProfile& p = CAMERA_PROFILES[i];
    Serial.printf("[CAM] Probando perfil: %s...\n", p.name);

    camera_config_t config = {};
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;
    config.pin_d0 = p.y2;
    config.pin_d1 = p.y3;
    config.pin_d2 = p.y4;
    config.pin_d3 = p.y5;
    config.pin_d4 = p.y6;
    config.pin_d5 = p.y7;
    config.pin_d6 = p.y8;
    config.pin_d7 = p.y9;
    config.pin_xclk = p.xclk;
    config.pin_pclk = p.pclk;
    config.pin_vsync = p.vsync;
    config.pin_href = p.href;
    config.pin_sccb_sda = p.siod;
    config.pin_sccb_scl = p.sioc;
    config.pin_pwdn = p.pwdn;
    config.pin_reset = p.reset;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_JPEG;

    if (has_psram) {
      config.frame_size = FRAMESIZE_VGA;
      config.jpeg_quality = 12;
      config.fb_count = 2;
      config.fb_location = CAMERA_FB_IN_PSRAM;
      config.grab_mode = CAMERA_GRAB_LATEST;
    } else {
      config.frame_size = FRAMESIZE_QVGA;
      config.jpeg_quality = 15;
      config.fb_count = 1;
      config.fb_location = CAMERA_FB_IN_DRAM;
      config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
    }

    esp_err_t err = esp_camera_init(&config);
    if (err == ESP_OK) {
      active_profile = p.name;
      sensor_t* s = esp_camera_sensor_get();
      if (s) {
        sensor_pid = s->id.PID;
        Serial.printf("[CAM] Sensor detectado PID=0x%04x con perfil '%s'\n",
                      sensor_pid, p.name);
        if (sensor_pid == OV3660_PID) {
          s->set_vflip(s, 1);
          s->set_brightness(s, 1);
          s->set_saturation(s, -2);
        }
      }
      return true;
    }

    Serial.printf("[CAM] Perfil '%s' falló: 0x%x\n", p.name, err);
    delay(100);
  }

  return false;
}

static void init_wifi() {
  WiFi.setSleep(false);

  wifi_prefs.begin("tria-wifi", true);
  String saved_ssid = wifi_prefs.getString("ssid", "");
  String saved_pass = wifi_prefs.getString("pass", "");
  wifi_prefs.end();

  if (saved_ssid.length() == 0 && strlen(WIFI_SSID) > 0) {
    saved_ssid = String(WIFI_SSID);
    saved_pass = String(WIFI_PASSWORD);
  }

  if (saved_ssid.length() > 0) {
    WiFi.mode(WIFI_STA);
    if (connect_sta_with_timeout(saved_ssid, saved_pass, 12000)) {
      active_mode = "STA";
      active_ssid = saved_ssid;
      active_ip = WiFi.localIP().toString();
      if (MDNS.begin(MDNS_HOST)) {
        Serial.printf("[WIFI] mDNS activo: http://%s.local/\n", MDNS_HOST);
      }
      return;
    }
    Serial.println("[WIFI] No se pudo conectar al router guardado; iniciando modo AP...");
    WiFi.disconnect(true);
    delay(200);
  }

  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(AP_SSID, AP_PASSWORD);
  active_mode = "AP";
  active_ssid = AP_SSID;
  active_ip = WiFi.softAPIP().toString();
  Serial.printf("[WIFI] AP activo -> SSID: %s | Pass: %s | IP: %s\n",
                AP_SSID, AP_PASSWORD, active_ip.c_str());
}

static void start_http_servers() {
  httpd_config_t control_cfg = HTTPD_DEFAULT_CONFIG();
  control_cfg.server_port = 80;
  control_cfg.ctrl_port = 32768;
  control_cfg.max_uri_handlers = 12;

  if (httpd_start(&control_httpd, &control_cfg) == ESP_OK) {
    httpd_uri_t index_uri = {"/", HTTP_GET, index_handler, nullptr};
    httpd_uri_t health_uri = {"/health", HTTP_GET, health_handler, nullptr};
    httpd_uri_t capture_uri = {"/capture", HTTP_GET, capture_handler, nullptr};
    httpd_uri_t led_uri = {"/led", HTTP_GET, led_handler, nullptr};
    httpd_uri_t scan_uri = {"/wifi/scan", HTTP_GET, wifi_scan_handler, nullptr};
    httpd_uri_t connect_uri = {"/wifi/connect", HTTP_POST, wifi_connect_handler, nullptr};
    httpd_uri_t connect_opt_uri = {"/wifi/connect", HTTP_OPTIONS, options_handler, nullptr};
    httpd_uri_t reset_uri = {"/wifi/reset", HTTP_POST, wifi_reset_handler, nullptr};
    httpd_register_uri_handler(control_httpd, &index_uri);
    httpd_register_uri_handler(control_httpd, &health_uri);
    httpd_register_uri_handler(control_httpd, &capture_uri);
    httpd_register_uri_handler(control_httpd, &led_uri);
    httpd_register_uri_handler(control_httpd, &scan_uri);
    httpd_register_uri_handler(control_httpd, &connect_uri);
    httpd_register_uri_handler(control_httpd, &connect_opt_uri);
    httpd_register_uri_handler(control_httpd, &reset_uri);
  }

  httpd_config_t stream_cfg = HTTPD_DEFAULT_CONFIG();
  stream_cfg.server_port = 81;
  stream_cfg.ctrl_port = 32769;
  stream_cfg.lru_purge_enable = true;

  if (httpd_start(&stream_httpd, &stream_cfg) == ESP_OK) {
    httpd_uri_t stream_uri = {"/stream", HTTP_GET, stream_handler, nullptr};
    httpd_register_uri_handler(stream_httpd, &stream_uri);
  }
}

static void print_urls() {
  Serial.println("========================================");
  Serial.printf("[TRIA-CAM] Estado cámara: %s\n", camera_ready ? "OK" : "ERROR");
  Serial.printf("[TRIA-CAM] Modo Wi-Fi:    %s\n", active_mode.c_str());
  Serial.printf("[TRIA-CAM] Vista web:     http://%s/\n", active_ip.c_str());
  Serial.printf("[TRIA-CAM] Health JSON:   http://%s/health\n", active_ip.c_str());
  Serial.printf("[TRIA-CAM] Captura JPEG:  http://%s/capture\n", active_ip.c_str());
  Serial.printf("[TRIA-CAM] Stream MJPEG:  http://%s:81/stream\n", active_ip.c_str());
  Serial.println("========================================");
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n[TRIA-CAM] Iniciando ESP32-S3-CAM...");

  camera_ready = init_camera();
  set_leds(true);
  init_wifi();
  start_http_servers();
  print_urls();
}

void loop() {
  static unsigned long last_log = 0;
  if (millis() - last_log > 15000) {
    last_log = millis();
    print_urls();
  }
  delay(100);
}
