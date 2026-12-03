#pragma once

#include <juce_gui_extra/juce_gui_extra.h>
#include "PluginProcessor.h"

/** REI's page (three.js + brain.js, bundled inside the plug-in) in the system web view
    (WebView2 on Windows, WKWebView on macOS). A 60 Hz timer sends the host transport and the
    read-only audio analysis to the page - and, in overlay mode, the global cursor position.

    Used in two places: inside the plug-in window, and in the transparent overlay window. */
class ReiView final : public juce::Component,
                      private juce::Timer
{
public:
    enum class Mode { window, overlay };

    ReiView (ReiProcessor&, Mode, juce::Colour background);
    ~ReiView() override;

    void resized() override;

    /** Overlay: true when the cursor is over REI or over the page's UI (panel, menu). */
    std::function<void (bool)> onHitChanged;

    /** Overlay: the areas that must stay visible and clickable (REI, panel, menu), in this
        component's coordinates. */
    std::function<void (const juce::Array<juce::Rectangle<int>>&)> onRectsChanged;

    juce::WebBrowserComponent& getBrowser() noexcept { return web; }

    static void log (const juce::String&);

private:
    void timerCallback() override;
    void sendInit();
    void onSave (const juce::var&);
    juce::WebBrowserComponent::Options makeOptions (juce::Colour);

    ReiProcessor& processor;
    const Mode mode;
    rei::AudioAnalyser analyser;
    rei::AudioAnalyser::Result result;
    juce::WebBrowserComponent web;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (ReiView)
};
