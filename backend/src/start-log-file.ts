// Imported for its side effect, right after .env is loaded and before any other module,
// so a failed start (a missing SECRET exits while modules load) is written to the file too
import { getLogFile, logMaxBytesFromEnv, startLogFile } from './services/log-file';

const maxBytes = logMaxBytesFromEnv();

// LOG_MAX_SIZE_MB=0 turns the log file off
if (maxBytes > 0) {
    startLogFile({ file: getLogFile(), maxBytes });
}
