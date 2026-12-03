#include "ReiView.h"
#include "ReiWeb.h"

namespace
{
    const char* mimeFor (const juce::String& name)
    {
        if (name.endsWithIgnoreCase (".html")) return "text/html";
        if (name.endsWithIgnoreCase (".js"))   return "text/javascript";
        if (name.endsWithIgnoreCase (".json")) return "application/json";
        if (name.endsWithIgnoreCase (".png"))  return "image/png";
        if (name.endsWithIgnoreCase (".ttf"))  return "font/ttf";
        return "application/octet-stream";
    }

    /** Every bundled file is looked up by its file name (they are all unique):
        "/" -> index.html, "/lib/addons/loaders/GLTFLoader.js" -> GLTFLoader.js, ... */
    std::optional<juce::WebBrowserComponent::Resource> getResource (const juce::String& url)
    {
        auto path = url.upToFirstOccurrenceOf ("?", false, false).upToFirstOccurrenceOf ("#", false, false);
        auto name = path.fromLastOccurrenceOf ("/", false, false);
        if (name.isEmpty())
            name = "index.html";

        for (int i = 0; i < ReiWeb::namedResourceListSize; ++i)
        {
            if (name == juce::String (ReiWeb::getNamedResourceOriginalFilename (ReiWeb::namedResourceList[i])))
            {
                int size = 0;
                if (auto* data = ReiWeb::getNamedResource (ReiWeb::namedResourceList[i], size))
                {
                    std::vector<std::byte> bytes ((size_t) size);
                    std::memcpy (bytes.data(), data, (size_t) size);
                    return juce::WebBrowserComponent::Resource { std::move (bytes), mimeFor (name) };
                }
            }
        }
        return std::nullopt;
    }

    juce::var makeObject (std::initializer_list<std::pair<const char*, juce::var>> props)
    {
        auto* o = new juce::DynamicObject();
        for (auto& p : props)
            o->setProperty (p.first, p.second);
        return juce::var (o);
    }
}

juce::WebBrowserComponent::Options ReiView::makeOptions (juce::Colour background)
{
    using Options = juce::WebBrowserComponent::Options;

    const auto dataDir = juce::File::getSpecialLocation (juce::File::userApplicationDataDirectory)
                             .getChildFile ("BUYORBEALOSER").getChildFile ("rei").getChildFile ("webview");

    return Options{}
        .withBackend (Options::Backend::webview2)
        .withWinWebView2Options (Options::WinWebView2{}
                                     .withUserDataFolder (dataDir)
                                     .withBackgroundColour (background)
                                     .withStatusBarDisabled())
        .withNativeIntegrationEnabled()
        .withKeepPageLoadedWhenBrowserIsHidden()
        .withResourceProvider ([] (const juce::String& url) { return getResource (url); })
        .withEventListener ("reiHello", [this] (const juce::var&) { sendInit(); })
        .withEventListener ("reiSave",  [this] (const juce::var& v) { onSave (v); })
        .withEventListener ("reiHit",   [this] (const juce::var& v) { if (onHitChanged) onHitChanged ((bool) v.getProperty ("on", false)); })
        .withEventListener ("reiRects", [this] (const juce::var& v)
        {
            juce::Array<juce::Rectangle<int>> rects;
            if (auto* arr = v.getProperty ("r", {}).getArray())
                for (auto& item : *arr)
                    if (auto* a = item.getArray(); a != nullptr && a->size() == 4)
                        rects.add ({ (int) (*a)[0], (int) (*a)[1], (int) (*a)[2], (int) (*a)[3] });
            if (onRectsChanged) onRectsChanged (rects);
        })
        .withEventListener ("reiLog",   [] (const juce::var& v) { log ("page: " + v.getProperty ("msg", {}).toString()); });
}

ReiView::ReiView (ReiProcessor& p, Mode m, juce::Colour background)
    : processor (p), mode (m), web (makeOptions (background))
{
    setOpaque (false);
    addAndMakeVisible (web);

    auto url = juce::WebBrowserComponent::getResourceProviderRoot();
    if (mode == Mode::overlay)
    {
        url << "?overlay=1";
    }
    web.goToURL (url);
    log (juce::String (mode == Mode::overlay ? "overlay" : "window") + " view loading " + url);

    startTimerHz (60);
}

ReiView::~ReiView()
{
    stopTimer();
}

void ReiView::resized()
{
    web.setBounds (getLocalBounds());
}

void ReiView::sendInit()
{
    log ("page connected (" + juce::String (mode == Mode::overlay ? "overlay" : "window") + ")");
    const auto ui = processor.getUiState();
    web.emitEventIfBrowserIsVisible ("reiInit", makeObject ({ { "state", ui.state }, { "spr", ui.spr } }));
}

void ReiView::onSave (const juce::var& v)
{
    auto ui = processor.getUiState();
    ui.state = v.getProperty ("state", {}).toString();
    ui.spr = v.getProperty ("spr", {}).toString();
    processor.setUiState (ui);
}

void ReiView::timerCallback()
{
    analyser.analyse (processor.tap, result);

    const auto& t = processor.transport;
    auto frame = makeObject ({
        { "hasTransport", t.hasTransport.load() },
        { "playing", t.playing.load() },
        { "bpm", t.bpm.load() },
        { "ppq", t.ppq.load() },
        { "rms", result.rms },
        { "peak", result.peak },
        { "clip", (int) result.clip },
        { "sr", processor.tap.getSampleRate() },
        { "fd", juce::Base64::toBase64 (result.bytes.data(), result.bytes.size()) } });

    if (mode == Mode::overlay && isShowing())
    {
        // the overlay lets clicks through outside REI, so the page can't see the cursor by itself
        const auto m = juce::Desktop::getInstance().getMainMouseSource().getScreenPosition();
        const auto o = getScreenPosition().toFloat();
        frame.getDynamicObject()->setProperty ("cx", m.x - o.x);
        frame.getDynamicObject()->setProperty ("cy", m.y - o.y);
    }

    web.emitEventIfBrowserIsVisible ("reiFrame", frame);
}

void ReiView::log (const juce::String& msg)
{
    // A small log, handy when testing inside a DAW (%TEMP%\rei-log.txt, or $TMPDIR/rei-log.txt).
    static const auto file = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("rei-log.txt");
    if (file.getSize() > 256 * 1024)
        file.deleteFile();
    file.appendText (juce::Time::getCurrentTime().toString (true, true) + "  " + msg + "\n");
    juce::Logger::writeToLog ("rei. " + msg);
}
