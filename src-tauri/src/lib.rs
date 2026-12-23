use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const BACKEND_HOST: &str = "127.0.0.1";
const BACKEND_PORT: u16 = 8000;

struct BackendState(Mutex<Option<Child>>);

fn is_backend_reachable() -> bool {
    let addr: SocketAddr = match format!("{BACKEND_HOST}:{BACKEND_PORT}").parse() {
        Ok(parsed) => parsed,
        Err(_) => return false,
    };
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn find_sidecar_executable() -> Option<PathBuf> {
    let exe_path = std::env::current_exe().ok()?;
    let exe_dir = exe_path.parent()?;

    let candidates = [
        exe_dir.join("tria-backend.exe"),
        exe_dir.join("tria-backend-x86_64-pc-windows-msvc.exe"),
        exe_dir.join("tria-backend"),
    ];

    candidates.into_iter().find(|path| path.is_file())
}

fn resolve_data_dir() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let trimmed = local.trim();
            if !trimmed.is_empty() {
                return Some(PathBuf::from(trimmed).join("TRIA"));
            }
        }
    }
    None
}

fn spawn_backend_if_needed() -> Option<Child> {
    if is_backend_reachable() {
        return None;
    }

    let sidecar = find_sidecar_executable()?;
    let mut cmd = Command::new(sidecar);
    cmd.env("TRIA_HOST", BACKEND_HOST)
        .env("TRIA_PORT", BACKEND_PORT.to_string());

    if let Some(data_dir) = resolve_data_dir() {
        let _ = std::fs::create_dir_all(data_dir.join("models"));
        let _ = std::fs::create_dir_all(data_dir.join("data"));
        cmd.env("TRIA_DATA_DIR", data_dir);
    }

    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    match cmd.spawn() {
        Ok(child) => Some(child),
        Err(err) => {
            eprintln!("[TRIA] No se pudo iniciar el backend local: {err}");
            None
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(BackendState(Mutex::new(None)))
        .setup(|app| {
            let child = spawn_backend_if_needed();
            if let Ok(mut guard) = app.state::<BackendState>().0.lock() {
                *guard = child;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error al inicializar la aplicación de escritorio TRIA");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Ok(mut guard) = app_handle.state::<BackendState>().0.lock() {
                if let Some(mut child) = guard.take() {
                    // PyInstaller --onefile crea un proceso hijo: hay que cerrar todo el árbol.
                    #[cfg(target_os = "windows")]
                    let _ = Command::new("taskkill")
                        .args(["/PID", &child.id().to_string(), "/T", "/F"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .status();
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    });
}
