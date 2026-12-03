#pragma once

#include <juce_gui_basics/juce_gui_basics.h>

/** Native tweaks that turn a borderless JUCE window holding a web view into a
    "PNG on top of the DAW": only REI is drawn, everything else shows the apps below
    and lets the mouse through. */
namespace rei::overlay
{
    enum class Tech
    {
        colourKey,   // Windows: layered colour key (does NOT work: WebView2 doesn't render in it - kept for reference)
        juceAlpha,   // Windows: JUCE non-opaque window + transparent WebView2 (draws a white background: no)
        blur,        // Windows: opaque window, DWM blur-behind with an empty region + transparent WebView2
        dwm,         // Windows: opaque window, DWM frame extended over the client + transparent WebView2
        nsWindow     // macOS: non-opaque NSWindow + WKWebView without background (real alpha)
    };

    /** Windows: the colour the page paints where REI isn't. Close to her outline colour so the
        anti-aliased edge pixels don't make a visible fringe. */
    inline const juce::Colour kKey { (juce::uint8) 1, (juce::uint8) 0, (juce::uint8) 2 };

    Tech defaultTech();

    /** true when the JUCE window must be opaque (the transparency comes from the OS). */
    inline bool usesOpaqueWindow (Tech t) { return t == Tech::colourKey || t == Tech::blur || t == Tech::dwm; }

    /** After addToDesktop. nativeHandle = ComponentPeer::getNativeHandle(). */
    void makeTransparent (void* nativeHandle, Tech);

    /** true = the mouse goes to the windows below. */
    void setClickThrough (void* nativeHandle, bool);

    /** Keep above the DAW (and above full-screen apps on macOS). */
    void setFloating (void* nativeHandle, bool);
}
