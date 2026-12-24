#ifndef LOCALAPPDATA_H
#define LOCALAPPDATA_H

#include <string>

/* The app's folder for logs, caches and other data that stays on this machine:
 * %LOCALAPPDATA%\backpack. Created if missing. Throws com_error if Windows
 * can't tell where it is.
 */
std::wstring localappdata(void);

#endif /* LOCALAPPDATA_H */
