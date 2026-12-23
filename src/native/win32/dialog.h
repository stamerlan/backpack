#ifndef DIALOG_H
#define DIALOG_H

#include <string>
#include <windows.h>
#include "window.h"

/* File dialogs, shown modally over the owner window */
namespace dialog {

window_t::paths_t open(HWND owner, bool multiple,
	const window_t::filters_t& filters);
window_t::paths_t save(HWND owner, const std::string& filename,
	const window_t::filters_t& filters);

} /* namespace dialog */

#endif /* DIALOG_H */
