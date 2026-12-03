#include <juce_core/system/juce_TargetPlatform.h>

#if JUCE_WINDOWS
 #ifndef NOMINMAX
  #define NOMINMAX
 #endif
 #include <windows.h>
 #include <dwmapi.h>
 #pragma comment (lib, "dwmapi.lib")
#endif

#include "OverlayPlatform.h"

namespace rei::overlay
{
#if JUCE_WINDOWS

Tech defaultTech()
{
    // REI_OVERLAY_TECH=dwm switches technique (used by the CI comparison)
    const auto env = juce::SystemStats::getEnvironmentVariable ("REI_OVERLAY_TECH", {});
    if (env == "juce")     return Tech::juceAlpha;
    if (env == "blur")     return Tech::blur;
    if (env == "colorkey") return Tech::colourKey;
    return Tech::dwm;
}

void makeTransparent (void* handle, Tech tech)
{
    auto hwnd = (HWND) handle;
    if (hwnd == nullptr)
        return;

    auto ex = GetWindowLongPtrW (hwnd, GWL_EXSTYLE);
    ex |= WS_EX_TOOLWINDOW;   // no taskbar button
    ex &= ~(LONG_PTR) WS_EX_APPWINDOW;

    if (tech == Tech::colourKey)
    {
        SetWindowLongPtrW (hwnd, GWL_EXSTYLE, ex | WS_EX_LAYERED);
        SetLayeredWindowAttributes (hwnd, RGB (kKey.getRed(), kKey.getGreen(), kKey.getBlue()), 255, LWA_COLORKEY);
    }
    else
    {
        SetWindowLongPtrW (hwnd, GWL_EXSTYLE, ex);
        if (tech == Tech::dwm)
        {
            MARGINS m { -1, -1, -1, -1 };
            DwmExtendFrameIntoClientArea (hwnd, &m);
        }
        else if (tech == Tech::blur)
        {
            DWM_BLURBEHIND bb {};
            bb.dwFlags = DWM_BB_ENABLE | DWM_BB_BLURREGION;
            bb.fEnable = TRUE;
            bb.hRgnBlur = CreateRectRgn (0, 0, -1, -1);   // empty region: alpha without the blur
            DwmEnableBlurBehindWindow (hwnd, &bb);
            DeleteObject (bb.hRgnBlur);
        }
    }

    SetWindowPos (hwnd, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
}

void setClickThrough (void* handle, bool through)
{
    auto hwnd = (HWND) handle;
    if (hwnd == nullptr)
        return;

    // WS_EX_TRANSPARENT only lets clicks through on a layered window. The colour-key window is
    // always layered; the others become layered only while the cursor is away from REI.
    auto ex = GetWindowLongPtrW (hwnd, GWL_EXSTYLE);

    BYTE a = 0; COLORREF key = 0; DWORD flags = 0;
    const bool colourKeyed = (ex & WS_EX_LAYERED) != 0 && GetLayeredWindowAttributes (hwnd, &key, &a, &flags) && (flags & LWA_COLORKEY) != 0;

    LONG_PTR wanted = ex;
    if (colourKeyed)
        wanted = through ? (ex | WS_EX_TRANSPARENT) : (ex & ~(LONG_PTR) WS_EX_TRANSPARENT);
    else
        wanted = through ? (ex | WS_EX_TRANSPARENT | WS_EX_LAYERED) : (ex & ~(LONG_PTR) (WS_EX_TRANSPARENT | WS_EX_LAYERED));

    if (wanted != ex)
    {
        SetWindowLongPtrW (hwnd, GWL_EXSTYLE, wanted);
        if (! colourKeyed && through)
            SetLayeredWindowAttributes (hwnd, 0, 255, LWA_ALPHA);
    }
}

void setFloating (void* handle, bool top)
{
    if (auto hwnd = (HWND) handle)
        SetWindowPos (hwnd, top ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

#elif ! JUCE_MAC

Tech defaultTech() { return Tech::colourKey; }
void makeTransparent (void*, Tech) {}
void setClickThrough (void*, bool) {}
void setFloating (void*, bool) {}

#endif
} // namespace rei::overlay
