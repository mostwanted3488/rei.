#include "Overlay.h"

using namespace rei::overlay;

OverlayWindow::OverlayWindow (ReiProcessor& p, juce::Rectangle<int> screenArea, bool top)
    : tech (defaultTech()),
      view (p, ReiView::Mode::overlay, juce::Colours::transparentBlack),
      area (screenArea),
      onTop (top)
{
    addAndMakeVisible (view);

    // macOS (and the dwm comparison): the page reports whether the cursor is over REI / the UI
    view.onHitChanged = [this] (bool overReiOrUi)
    {
        if (tech == Tech::hostWindow)
            return;
        clickThrough = ! overReiOrUi;
        if (auto* peer = getPeer())
            setClickThrough (peer->getNativeHandle(), clickThrough);
    };

    // Windows: the page reports the areas to keep (REI, menu, panel); the rest of the window
    // doesn't exist for the mouse
    view.onRectsChanged = [this] (const juce::Array<juce::Rectangle<int>>& r)
    {
        rects = r;
        applyRegion();
    };

    if (tech == Tech::hostWindow)
    {
        const auto physical = juce::Desktop::getInstance().getDisplays().logicalToPhysical (area);
        host = createHost (physical, onTop);
        setOpaque (true);   // no surface anyway: only the web view's own content shows
        setBounds (0, 0, area.getWidth(), area.getHeight());
        addToDesktop (0, host);
        if (auto* peer = getPeer())
            peer->setCurrentRenderingEngine (0);   // GDI: draws nothing visible in a window without surface
    }
    else
    {
        setOpaque (tech == Tech::dwm);
        setBounds (area);
        addToDesktop (0);
        if (tech == Tech::dwm)
            if (auto* peer = getPeer())
                peer->setCurrentRenderingEngine (0);
        setAlwaysOnTop (onTop);
    }

    setVisible (true);
    applyNative();

    ReiView::log ("overlay window " + area.toString() + " tech " + juce::String ((int) tech)
                  + (tech == Tech::hostWindow ? (host != nullptr ? " (host ok)" : " (host FAILED)") : ""));
    startTimerHz (4);
}

OverlayWindow::~OverlayWindow()
{
    stopTimer();
    removeFromDesktop();
    destroyHost (host);
}

float OverlayWindow::scaleForArea() const
{
    if (auto* d = juce::Desktop::getInstance().getDisplays().getDisplayForRect (area))
        return (float) d->scale;
    return 1.0f;
}

void OverlayWindow::applyRegion()
{
    if (tech != Tech::hostWindow || host == nullptr)
        return;

    const float s = scaleForArea();
    juce::Array<juce::Rectangle<int>> physical;
    for (auto& r : rects)
        physical.add (r.toFloat().transformedBy (juce::AffineTransform::scale (s)).getSmallestIntegerContainer());
    setHostRegion (host, physical);
}

void OverlayWindow::applyNative()
{
    if (tech == Tech::hostWindow)
    {
        setHostTopmost (host, onTop);
        return;
    }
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
    if (tech != Tech::hostWindow)
        setAlwaysOnTop (top);
    applyNative();
}

void OverlayWindow::moveToScreenArea (juce::Rectangle<int> newArea)
{
    area = newArea;
    if (tech == Tech::hostWindow)
    {
        setHostBounds (host, juce::Desktop::getInstance().getDisplays().logicalToPhysical (area));
        setBounds (0, 0, area.getWidth(), area.getHeight());
        applyRegion();
    }
    else
    {
        setBounds (area);
    }
}

void OverlayWindow::paint (juce::Graphics& g)
{
    if (tech == Tech::dwm)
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
    {
        if (tech == Tech::hostWindow)
            setHostTopmost (host, true);
        else if (auto* peer = getPeer())
            setFloating (peer->getNativeHandle(), true);
    }
}
