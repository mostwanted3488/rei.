#pragma once

#include "ReiView.h"

/** The plug-in window.
    - "On screen" (default): REI lives in a transparent window on top of the DAW; this window
      only holds a few switches.
    - "In this window": REI's page is shown here, like the preview. */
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
    void setOverlay (bool on);
    void refresh();
    juce::Rectangle<int> screenAreaHere() const;

    ReiProcessor& processor;
    std::unique_ptr<ReiView> windowView;

    juce::TextButton modeButton, topButton, bringButton;
    bool started = false;

    static constexpr int kBar = 34;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (ReiEditor)
};
