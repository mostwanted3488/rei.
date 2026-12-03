#pragma once

#include <juce_gui_extra/juce_gui_extra.h>
#include "PluginProcessor.h"

/** The plug-in window: REI's page (three.js + brain.js, bundled inside the plug-in) running in
    the system web view (WebView2 on Windows, WKWebView on macOS). A 60 Hz timer sends the
    host transport and the read-only audio analysis to the page. */
class ReiEditor final : public juce::AudioProcessorEditor,
                        private juce::Timer
{
public:
    explicit ReiEditor (ReiProcessor&);
    ~ReiEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void sendInit();
    void onSave (const juce::var&);
    static void log (const juce::String&);

    juce::WebBrowserComponent::Options makeOptions();

    ReiProcessor& processor;
    rei::AudioAnalyser analyser;
    rei::AudioAnalyser::Result result;
    juce::WebBrowserComponent web;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (ReiEditor)
};
