#[cfg(target_os = "macos")]
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{WebviewUrl, WebviewWindowBuilder};

pub fn open(app: &tauri::App) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("ShellCraft")
        .inner_size(1210., 790.)
        .min_inner_size(820., 540.)
        .center();
    #[cfg(target_os = "macos")]
    let builder = builder
        .transparent(true)
        .effects(
            EffectsBuilder::new()
                .effect(Effect::Sidebar)
                .state(EffectState::FollowsWindowActiveState)
                .build(),
        )
        .decorations(true)
        .hidden_title(true)
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .traffic_light_position(tauri::LogicalPosition::new(13., 15.));
    #[cfg(not(target_os = "macos"))]
    let builder = builder
        .decorations(false)
        .background_color(tauri::window::Color(16, 19, 24, 255));
    builder.build()?;
    Ok(())
}
