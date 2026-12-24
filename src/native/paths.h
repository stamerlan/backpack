#ifndef PATHS_H
#define PATHS_H

#include <filesystem>

/* The app's per-user folders. Each platform implements them. A folder may not
 * exist yet: whoever writes there creates it. Throw if the OS can't tell where
 * the folder is.
 */

/* Settings and anything else worth keeping */
std::filesystem::path appdata(void);

/* Data that may be deleted at any time. It can grow to hundreds of megabytes,
 * so it is kept out of a Windows roaming profile.
 */
std::filesystem::path appcache(void);

/* Log files */
std::filesystem::path applogs(void);

#endif /* PATHS_H */
