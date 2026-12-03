use std::path::Path;

use tracing_appender::rolling::{Builder, Rotation};
use tracing_subscriber::{EnvFilter, fmt, prelude::*};

/// iroh logs relay and path details only at debug level: set
/// `RUST_LOG=zephyr_lib=debug,iroh=debug` to see them.
const DEFAULT_FILTER: &str = "warn,zephyr_lib=info";
const MAX_LOG_FILES: usize = 7;

/// A bundled app has no terminal, so the file is the only record.
pub(crate) fn init(log_dir: &Path) {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(DEFAULT_FILTER));

    let appender = Builder::new()
        .rotation(Rotation::DAILY)
        .filename_prefix("zephyr")
        .filename_suffix("log")
        .max_log_files(MAX_LOG_FILES)
        .build(log_dir);

    let (file_layer, file_error) = match appender {
        Ok(appender) => (
            Some(fmt::layer().with_ansi(false).with_writer(appender)),
            None,
        ),
        Err(e) => (None, Some(e)),
    };

    let _ = tracing_subscriber::registry()
        .with(filter)
        .with(fmt::layer().with_writer(std::io::stderr))
        .with(file_layer)
        .try_init();

    if let Some(e) = file_error {
        tracing::warn!("failed to open log file in {}: {e}", log_dir.display());
    }
}
