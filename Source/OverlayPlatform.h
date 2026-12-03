#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

/** Native side of the overlay: a window above the DAW where only REI (and her menu / panel
    when open) is drawn and clickable - the rest shows and receives the apps below, like a PNG.

    Windows: a native popup window created with WS_EX_NOREDIRECTIONBITMAP (it has no surface of
             its own, so only the web view's DirectComposition content is visible, with alpha).
             The JUCE component holding the web view is attached to it as a child. Clicks: the
             window region is kept to the areas the page reports (REI, panel, menu).
    macOS:   a non-opaque NSWindow, WKWebView without background. Clicks: ignoresMouseEvents is
             switched by the page reporting whether the cursor is over REI / the UI. */
namespace rei::overlay
{
    enum class Tech
    {
        hostWindow,   // Windows (default)
        dwm,          // Windows: opaque JUCE window + DWM frame over the client (comparison only)
        nsWindow      // macOS
    };

    Tech defaultTech();

    // --- Windows host window (physical pixels) ---------------------------------------------
    void* createHost (juce::Rectangle<int> physicalBounds, bool topmost);
    void  destroyHost (void* host);
    void  setHostBounds (void* host, juce::Rectangle<int> physicalBounds);
    void  setHostTopmost (void* host, bool);
    /** Only these rectangles (physical pixels, relative to the window) are drawn and clickable. */
    void  setHostRegion (void* host, const juce::Array<juce::Rectangle<int>>& rects);

    // --- JUCE peer handle (dwm / macOS) ------------------------------------------------------
    void makeTransparent (void* nativeHandle, Tech);
    void setClickThrough (void* nativeHandle, bool);
    void setFloating (void* nativeHandle, bool);
}
