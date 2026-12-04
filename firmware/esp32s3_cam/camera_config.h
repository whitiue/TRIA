#pragma once

// ============================================================================
// Configuración de red y perfiles de pines para ESP32-S3-CAM (TRIA)
// ============================================================================
//
// 1. Si dejas WIFI_SSID vacío ("") o falla la conexión en 12 s, la cámara
//    levantará automáticamente su propio punto de acceso Wi-Fi:
//      SSID: TRIA-CAM   |   Pass: tria1234   |   IP: 192.168.4.1
// 2. Para conectarla a tu Wi-Fi (recomendado, 2.4 GHz), escribe aquí tus datos:
#define WIFI_SSID     ""
#define WIFI_PASSWORD ""

// Fallback automático a modo Access Point (AP)
#define AP_SSID       "TRIA-CAM"
#define AP_PASSWORD   "tria1234"
#define MDNS_HOST     "tria-cam"

struct CameraPinProfile {
  const char* name;
  int pwdn;
  int reset;
  int xclk;
  int siod;
  int sioc;
  int y9;
  int y8;
  int y7;
  int y6;
  int y5;
  int y4;
  int y3;
  int y2;
  int vsync;
  int href;
  int pclk;
};

// Perfiles de ESP32-S3-CAM (DFR1154 primero, seguido por perfiles oficiales de Espressif)
static const CameraPinProfile CAMERA_PROFILES[] = {
    {"DFRobot ESP32-S3 AI Camera (DFR1154)", -1, -1, 5, 8, 9, 4, 6, 7, 14, 17, 21, 18, 16, 1, 2, 15},
    {"ESP32S3_EYE / WROOM-1 / Freenove", -1, -1, 15, 4, 5, 16, 17, 18, 12, 10, 8, 9, 11, 6, 7, 13},
    {"DFRobot FireBeetle2 / Romeo S3", -1, -1, 45, 1, 2, 48, 46, 8, 7, 4, 41, 40, 39, 6, 42, 5},
    {"XIAO ESP32S3 Sense", -1, -1, 10, 40, 39, 48, 11, 12, 14, 16, 18, 17, 15, 38, 47, 13},
    {"ESP32S3 CAM LCD", -1, -1, 40, 17, 18, 39, 41, 42, 12, 3, 14, 47, 13, 21, 38, 11},
};
