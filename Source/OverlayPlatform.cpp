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
    return env == "dwm" ? Tech::dwm : env == "colorkey" ? Tech::colourKey : Tech::juceAlpha;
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
    }

    SetWindowPos (hwnd, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
}

void setClickThrough (void* handle, bool through)
{
    auto hwnd = (HWND) handle;
    if (hwnd == nullptr)
        return;

    auto ex = GetWindowLongPtrW (hwnd, GWL_EXSTYLE);
    if ((ex & WS_EX_LAYERED) == 0)
        return;   // WS_EX_TRANSPARENT only lets clicks through on layered windows
    const auto wanted = through ? (ex | WS_EX_TRANSPARENT) : (ex & ~(LONG_PTR) WS_EX_TRANSPARENT);
    if (wanted != ex)
        SetWindowLongPtrW (hwnd, GWL_EXSTYLE, wanted);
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
