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

namespace
{
    // Every call that takes coordinates runs per-monitor DPI aware, so physical pixels match
    // JUCE's Displays::logicalToPhysical whatever the host's own DPI mode is.
    struct DpiScope
    {
        using Ctx = HANDLE;
        using Fn  = Ctx (WINAPI*) (Ctx);
        DpiScope()
        {
            static const Fn fn = []
            {
                if (auto user32 = GetModuleHandleW (L"user32.dll"))
                    return (Fn) (void*) GetProcAddress (user32, "SetThreadDpiAwarenessContext");
                return (Fn) nullptr;
            }();
            set = fn;
            if (set != nullptr)
                previous = set ((Ctx) (LONG_PTR) -4);   // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
        }
        ~DpiScope() { if (set != nullptr && previous != nullptr) set (previous); }
        Fn set = nullptr;
        Ctx previous = nullptr;
    };

    HINSTANCE thisModule()
    {
        HMODULE module = nullptr;
        GetModuleHandleExW (GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                            (LPCWSTR) (void*) &thisModule, &module);
        return (HINSTANCE) module;
    }

    constexpr const wchar_t* kHostClass = L"rei_overlay_host";
    int hostClassUsers = 0;

    LRESULT CALLBACK hostProc (HWND h, UINT msg, WPARAM wp, LPARAM lp)
    {
        switch (msg)
        {
            case WM_ERASEBKGND:    return 1;                // nothing to paint: no surface
            case WM_MOUSEACTIVATE: return MA_NOACTIVATE;    // don't steal focus from the DAW on click
            default: break;
        }
        return DefWindowProcW (h, msg, wp, lp);
    }
}

Tech defaultTech()
{
    // REI_OVERLAY_TECH=dwm switches technique (used by the CI comparison)
    return juce::SystemStats::getEnvironmentVariable ("REI_OVERLAY_TECH", {}) == "dwm" ? Tech::dwm : Tech::hostWindow;
}

void* createHost (juce::Rectangle<int> r, bool topmost)
{
    const DpiScope dpi;

    if (hostClassUsers++ == 0)
    {
        WNDCLASSEXW wc {};
        wc.cbSize = sizeof (wc);
        wc.lpfnWndProc = &hostProc;
        wc.hInstance = thisModule();
        wc.hCursor = LoadCursor (nullptr, IDC_ARROW);
        wc.hbrBackground = nullptr;
        wc.lpszClassName = kHostClass;
        RegisterClassExW (&wc);
    }

    DWORD ex = WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW;
    if (topmost)
        ex |= WS_EX_TOPMOST;

    auto hwnd = CreateWindowExW (ex, kHostClass, L"rei.", WS_POPUP | WS_CLIPCHILDREN,
                                 r.getX(), r.getY(), juce::jmax (1, r.getWidth()), juce::jmax (1, r.getHeight()),
                                 nullptr, nullptr, thisModule(), nullptr);
    if (hwnd == nullptr)
    {
        --hostClassUsers;
        return nullptr;
    }

    // nothing visible / clickable until the page says where REI is
    SetWindowRgn (hwnd, CreateRectRgn (0, 0, 0, 0), FALSE);
    ShowWindow (hwnd, SW_SHOWNOACTIVATE);
    return hwnd;
}

void destroyHost (void* host)
{
    if (host == nullptr)
        return;
    const DpiScope dpi;
    DestroyWindow ((HWND) host);
    if (--hostClassUsers == 0)
        UnregisterClassW (kHostClass, thisModule());
}

void setHostBounds (void* host, juce::Rectangle<int> r)
{
    if (host == nullptr) return;
    const DpiScope dpi;
    SetWindowPos ((HWND) host, nullptr, r.getX(), r.getY(), juce::jmax (1, r.getWidth()), juce::jmax (1, r.getHeight()),
                  SWP_NOACTIVATE | SWP_NOZORDER);
}

void setHostTopmost (void* host, bool top)
{
    if (host != nullptr)
        SetWindowPos ((HWND) host, top ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

void setHostRegion (void* host, const juce::Array<juce::Rectangle<int>>& rects)
{
    if (host == nullptr) return;
    auto rgn = CreateRectRgn (0, 0, 0, 0);
    for (auto& r : rects)
    {
        auto part = CreateRectRgn (r.getX(), r.getY(), r.getRight(), r.getBottom());
        CombineRgn (rgn, rgn, part, RGN_OR);
        DeleteObject (part);
    }
    SetWindowRgn ((HWND) host, rgn, TRUE);   // the system owns rgn from here
}

void makeTransparent (void* handle, Tech tech)
{
    auto hwnd = (HWND) handle;
    if (hwnd == nullptr || tech != Tech::dwm)
        return;
    auto ex = GetWindowLongPtrW (hwnd, GWL_EXSTYLE);
    SetWindowLongPtrW (hwnd, GWL_EXSTYLE, (ex | WS_EX_TOOLWINDOW) & ~(LONG_PTR) WS_EX_APPWINDOW);
    MARGINS m { -1, -1, -1, -1 };
    DwmExtendFrameIntoClientArea (hwnd, &m);
}

void setClickThrough (void* handle, bool through)
{
    auto hwnd = (HWND) handle;
    if (hwnd == nullptr) return;
    auto ex = GetWindowLongPtrW (hwnd, GWL_EXSTYLE);
    const auto wanted = through ? (ex | WS_EX_TRANSPARENT | WS_EX_LAYERED) : (ex & ~(LONG_PTR) (WS_EX_TRANSPARENT | WS_EX_LAYERED));
    if (wanted != ex)
    {
        SetWindowLongPtrW (hwnd, GWL_EXSTYLE, wanted);
        if (through)
            SetLayeredWindowAttributes (hwnd, 0, 255, LWA_ALPHA);
    }
}

void setFloating (void* handle, bool top)
{
    if (auto hwnd = (HWND) handle)
        SetWindowPos (hwnd, top ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

#elif ! JUCE_MAC

Tech defaultTech() { return Tech::hostWindow; }
void* createHost (juce::Rectangle<int>, bool) { return nullptr; }
void destroyHost (void*) {}
void setHostBounds (void*, juce::Rectangle<int>) {}
void setHostTopmost (void*, bool) {}
void setHostRegion (void*, const juce::Array<juce::Rectangle<int>>&) {}
void makeTransparent (void*, Tech) {}
void setClickThrough (void*, bool) {}
void setFloating (void*, bool) {}

#endif
} // namespace rei::overlay
