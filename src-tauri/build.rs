fn main() {
    #[cfg(target_os = "linux")]
    {
        println!("cargo:rustc-link-lib=poppler-glib");
        println!("cargo:rustc-link-lib=gobject-2.0");
        println!("cargo:rustc-link-lib=glib-2.0");
        println!("cargo:rustc-link-lib=cairo");
    }
    tauri_build::build();
}
