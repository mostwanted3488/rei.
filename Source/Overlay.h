#pragma once

#include "ReiView.h"
#include "OverlayPlatform.h"

/** The transparent window REI lives in, on top of the DAW. It covers the work area of one
    screen; only REI (and her menu / settings panel when open) is visible and clickable,
    everything else goes to the apps below. Drag her anywhere and drop her.

    Owned by the processor, not by the plug-in window: closing the plug-in window keeps her
    on screen. */
class OverlayWindow final : public juce::Component,
                            private juce::Timer
{
public:
    OverlayWindow (ReiProcessor&, juce::Rectangle<int> screenArea, bool onTop);
    ~OverlayWindow() override;

    void setOnTop (bool);
    void moveToScreenArea (juce::Rectangle<int>);

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void applyNative();

    const rei::overlay::Tech tech;
    ReiView view;
    bool onTop = true, clickThrough = false;
    int ticks = 0;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (OverlayWindow)
};
