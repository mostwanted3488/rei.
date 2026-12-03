#include "Overlay.h"

using namespace rei::overlay;

namespace
{
    juce::Colour backgroundFor (Tech t)
    {
        switch (t)
        {
            case Tech::colourKey: return kKey;                              // opaque key colour
            case Tech::juceAlpha:
            case Tech::blur:
            case Tech::dwm:
            case Tech::nsWindow:  return juce::Colours::transparentBlack;   // no web view background
        }
        return juce::Colours::transparentBlack;
    }
}

OverlayWindow::OverlayWindow (ReiProcessor& p, juce::Rectangle<int> area, bool top)
    : tech (defaultTech()),
      view (p, ReiView::Mode::overlay, backgroundFor (tech)),
      onTop (top)
{
    // Windows: an opaque window (layered colour key / DWM do the transparency).
    // macOS: a non-opaque NSWindow, the WKWebView draws with real alpha.
    setOpaque (usesOpaqueWindow (tech));
    addAndMakeVisible (view);

    view.onHitChanged = [this] (bool overReiOrUi)
    {
        clickThrough = ! overReiOrUi;
        ReiView::log (overReiOrUi ? "cursor over REI / UI: clickable" : "cursor away: click-through");
        if (auto* peer = getPeer())
            setClickThrough (peer->getNativeHandle(), clickThrough);
    };

    setBounds (area);
    addToDesktop (0);
   #if JUCE_WINDOWS
    // software renderer: its back buffer keeps alpha = 0 where we paint transparent black,
    // which DWM (blur-behind / extended frame) shows as "nothing"
    if (usesOpaqueWindow (tech) && tech != Tech::colourKey)
        if (auto* peer = getPeer())
            peer->setCurrentRenderingEngine (0);
   #endif
    setAlwaysOnTop (onTop);
    setVisible (true);
    applyNative();

    ReiView::log ("overlay window " + area.toString() + " tech " + juce::String ((int) tech));
    startTimerHz (4);
}

OverlayWindow::~OverlayWindow()
{
    stopTimer();
}

void OverlayWindow::applyNative()
{
    if (auto* peer = getPeer())
    {
        auto* h = peer->getNativeHandle();
        makeTransparent (h, tech);
        setFloating (h, onTop);
        setClickThrough (h, clickThrough);
    }
}

void OverlayWindow::setOnTop (bool top)
{
    onTop = top;
    setAlwaysOnTop (top);
    if (auto* peer = getPeer())
        setFloating (peer->getNativeHandle(), top);
}

void OverlayWindow::moveToScreenArea (juce::Rectangle<int> area)
{
    setBounds (area);
}

void OverlayWindow::paint (juce::Graphics& g)
{
    if (tech == Tech::colourKey)
        g.fillAll (kKey);   // never visible: same colour as the key
    else if (usesOpaqueWindow (tech))
        g.fillAll (juce::Colours::transparentBlack);
}

void OverlayWindow::resized()
{
    view.setBounds (getLocalBounds());
}

void OverlayWindow::timerCallback()
{
    // the web view creates its native views lazily: re-apply the native tweaks for a few seconds,
    // then keep the window above the DAW (some hosts raise their own windows over "topmost" ones)
    if (++ticks < 40)
        applyNative();
    else if (onTop)
        if (auto* peer = getPeer())
            setFloating (peer->getNativeHandle(), true);
}
