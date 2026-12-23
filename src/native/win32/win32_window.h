#ifndef WIN32_WINDOW_H
#define WIN32_WINDOW_H

#include <stdint.h>
#include <string>

#include <windows.h>

#include "window.h"

class win32_window_t : public window_t {
public:
	win32_window_t(HWND hwnd, ATOM atom) noexcept;
	~win32_window_t(void) override;

	HWND hwnd(void) const noexcept { return handle; }

	void defer(std::function<void(void)> fn) override;
	void set_title(const std::string& title) override;
	void hide(void) override;
	void set_theme(const std::string& mode) override;
	paths_t show_open_dialog(bool multiple,
		const filters_t& filters) override;
	paths_t show_save_dialog(const std::string& filename,
		const filters_t& filters) override;

	void show(void) const noexcept;
	void fill(HDC dc, uint32_t rgb) const noexcept;
	bool is_system_theme(void) const noexcept;
	bool is_dark_theme(void) const noexcept;

private:
	HWND handle = nullptr;
	ATOM atom = 0;

	struct {
		bool sys;
		bool dark;
	} theme = { true, false };
};

#endif /* WIN32_WINDOW_H */
