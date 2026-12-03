#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

/** Native tweaks that turn a borderless JUCE window holding a web view into a
    "PNG on top of the DAW": only REI is drawn, everything else shows the apps below
    and lets the mouse through. */
namespace rei::overlay
{
    enum class Tech
    {
        colourKey,   // Windows: layered window, every pixel of kKey is transparent and click-through
        dwm,         // Windows: DWM glass + transparent WebView2 background (alternative)
        nsWindow     // macOS: non-opaque NSWindow + WKWebView without background (real alpha)
    };

    /** Windows: the colour the page paints where REI isn't. Close to her outline colour so the
        anti-aliased edge pixels don't make a visible fringe. */
    inline const juce::Colour kKey { (juce::uint8) 1, (juce::uint8) 0, (juce::uint8) 2 };

    Tech defaultTech();

    /** After addToDesktop. nativeHandle = ComponentPeer::getNativeHandle(). */
    void makeTransparent (void* nativeHandle, Tech);

    /** true = the mouse goes to the windows below. */
    void setClickThrough (void* nativeHandle, bool);

    /** Keep above the DAW (and above full-screen apps on macOS). */
    void setFloating (void* nativeHandle, bool);
}
