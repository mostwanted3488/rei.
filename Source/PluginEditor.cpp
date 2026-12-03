#include "PluginEditor.h"
#include "Overlay.h"

namespace
{
    const juce::Colour kBg { 0xff101116 }, kLav { 0xffb9a2f0 }, kSil { 0xffc3c7d1 }, kDim { 0xff7d8396 };

    void style (juce::TextButton& b)
    {
        b.setColour (juce::TextButton::buttonColourId, juce::Colour (0xff16181d));
        b.setColour (juce::TextButton::buttonOnColourId, juce::Colour (0xff2a2340));
        b.setColour (juce::TextButton::textColourOffId, kSil);
        b.setColour (juce::TextButton::textColourOnId, juce::Colours::white);
        b.setColour (juce::ComboBox::outlineColourId, juce::Colour (0xff3b3f4a));
    }

    constexpr int kPanelW = 460, kPanelH = 250;
}

ReiEditor::ReiEditor (ReiProcessor& p)
    : AudioProcessorEditor (p), processor (p)
{
    for (auto* b : { &modeButton, &topButton, &bringButton })
    {
        style (*b);
        addAndMakeVisible (*b);
    }

    modeButton.onClick = [this] { setOverlay (! processor.getUiState().overlay); };
    topButton.onClick = [this]
    {
        auto ui = processor.getUiState();
        ui.onTop = ! ui.onTop;
        processor.setUiState (ui);
        if (auto* o = dynamic_cast<OverlayWindow*> (processor.overlayWindow.get()))
            o->setOnTop (ui.onTop);
        refresh();
    };
    bringButton.onClick = [this]
    {
        if (auto* o = dynamic_cast<OverlayWindow*> (processor.overlayWindow.get()))
            o->moveToScreenArea (screenAreaHere());
    };

    setResizable (true, true);
    setResizeLimits (420, 240, 4000, 3000);

    if (juce::SystemStats::getEnvironmentVariable ("REI_START_MODE", {}) == "window")   // CI
    {
        auto s = processor.getUiState();
        s.overlay = false;
        processor.setUiState (s);
    }

    const auto ui = processor.getUiState();
    if (ui.overlay)
    {
        setSize (kPanelW, kPanelH);
    }
    else
    {
        windowView = std::make_unique<ReiView> (processor, ReiView::Mode::window, kBg);
        addAndMakeVisible (*windowView);
        setSize (ui.width, ui.height);
    }

    refresh();
    startTimerHz (5);
}

ReiEditor::~ReiEditor()
{
    stopTimer();
}

juce::Rectangle<int> ReiEditor::screenAreaHere() const
{
    const auto& displays = juce::Desktop::getInstance().getDisplays();
    if (isShowing())
        if (auto* d = displays.getDisplayForRect (getScreenBounds()))
            return d->userArea;
    if (auto* d = displays.getPrimaryDisplay())
        return d->userArea;
    return { 0, 0, 1280, 720 };
}

void ReiEditor::timerCallback()
{
    // the overlay is created once the plug-in window is really on screen (never while a host
    // only scans or instantiates the plug-in)
    if (! started && isShowing())
    {
        started = true;
        if (processor.getUiState().overlay)
            setOverlay (true);
    }
}

void ReiEditor::setOverlay (bool on)
{
    auto ui = processor.getUiState();

    if (on)
    {
        windowView.reset();   // only one REI at a time
        if (processor.overlayWindow == nullptr)
            processor.overlayWindow = std::make_unique<OverlayWindow> (processor, screenAreaHere(), ui.onTop);
        if (! ui.overlay)
        {
            ui.width = getWidth();
            ui.height = getHeight();
        }
        ui.overlay = true;
        processor.setUiState (ui);
        setSize (kPanelW, kPanelH);
    }
    else
    {
        processor.overlayWindow.reset();
        ui.overlay = false;
        processor.setUiState (ui);
        windowView = std::make_unique<ReiView> (processor, ReiView::Mode::window, kBg);
        addAndMakeVisible (*windowView);
        setSize (ui.width, ui.height);
    }

    refresh();
}

void ReiEditor::refresh()
{
    const auto ui = processor.getUiState();
    modeButton.setButtonText (ui.overlay ? "Show REI in this window" : "Put REI on screen");
    topButton.setButtonText (juce::String ("Always on top: ") + (ui.onTop ? "ON" : "OFF"));
    topButton.setToggleState (ui.onTop, juce::dontSendNotification);
    topButton.setVisible (ui.overlay);
    bringButton.setButtonText ("Bring REI to this screen");
    bringButton.setVisible (ui.overlay);
    resized();
    repaint();
}

void ReiEditor::paint (juce::Graphics& g)
{
    g.fillAll (kBg);
    const auto ui = processor.getUiState();

    if (ui.overlay)
    {
        auto r = getLocalBounds().reduced (22, 18);
        g.setColour (kLav);
        g.setFont (juce::FontOptions (30.0f, juce::Font::bold));
        g.drawText ("rei.", r.removeFromTop (38), juce::Justification::left);
        g.setColour (kSil);
        g.setFont (juce::FontOptions (15.0f));
        g.drawFittedText ("REI is on your screen. Drag her anywhere and drop her on your DAW.\n"
                          "Right-click her for the menu and her settings.\n"
                          "Closing this window keeps her there.",
                          r.removeFromTop (70), juce::Justification::topLeft, 4);
        g.setColour (kDim);
        g.setFont (juce::FontOptions (12.0f));
        g.drawText ("@buyorbealoser", getLocalBounds().reduced (12, 8), juce::Justification::bottomRight);
    }
    else
    {
        g.setColour (juce::Colour (0xff22252c));
        g.fillRect (getLocalBounds().removeFromTop (kBar));
    }
}

void ReiEditor::resized()
{
    const auto ui = processor.getUiState();

    if (ui.overlay)
    {
        auto r = getLocalBounds().reduced (22, 18);
        r.removeFromTop (38 + 70 + 6);
        auto row = r.removeFromTop (32);
        topButton.setBounds (row.removeFromLeft (190));
        row.removeFromLeft (10);
        bringButton.setBounds (row.removeFromLeft (200));
        r.removeFromTop (10);
        modeButton.setBounds (r.removeFromTop (32).removeFromLeft (220));
    }
    else
    {
        auto bar = getLocalBounds().removeFromTop (kBar).reduced (6, 4);
        modeButton.setBounds (bar.removeFromRight (190));
        if (windowView != nullptr)
            windowView->setBounds (getLocalBounds().withTrimmedTop (kBar));

        auto s = processor.getUiState();
        if (! s.overlay && getWidth() > 0)
        {
            s.width = getWidth();
            s.height = getHeight();
            processor.setUiState (s);
        }
    }
}
