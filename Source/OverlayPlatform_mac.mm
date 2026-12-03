#include "OverlayPlatform.h"
#import <Cocoa/Cocoa.h>

namespace rei::overlay
{
namespace
{
    NSWindow* windowOf (void* handle)
    {
        auto* view = (NSView*) handle;
        return view != nil ? [view window] : nil;
    }

    void clearWebViewBackgrounds (NSView* v)
    {
        if (v == nil)
            return;

        if ([NSStringFromClass ([v class]) containsString: @"WKWebView"])
        {
            @try { [v setValue: @NO forKey: @"drawsBackground"]; } @catch (NSException*) {}
            if ([v respondsToSelector: @selector (setUnderPageBackgroundColor:)])
                [v performSelector: @selector (setUnderPageBackgroundColor:) withObject: [NSColor clearColor]];
        }

        for (NSView* child in [v subviews])
            clearWebViewBackgrounds (child);
    }
}

Tech defaultTech() { return Tech::nsWindow; }

void* createHost (juce::Rectangle<int>, bool) { return nullptr; }
void destroyHost (void*) {}
void setHostBounds (void*, juce::Rectangle<int>) {}
void setHostTopmost (void*, bool) {}
void setHostRegion (void*, const juce::Array<juce::Rectangle<int>>&) {}

void makeTransparent (void* handle, Tech)
{
    auto* view = (NSView*) handle;
    auto* window = windowOf (handle);
    if (window == nil)
        return;

    [window setOpaque: NO];
    [window setBackgroundColor: [NSColor clearColor]];
    [window setHasShadow: NO];
    [window setCollectionBehavior: NSWindowCollectionBehaviorCanJoinAllSpaces
                                 | NSWindowCollectionBehaviorFullScreenAuxiliary
                                 | NSWindowCollectionBehaviorIgnoresCycle];
    clearWebViewBackgrounds (view);
}

void setClickThrough (void* handle, bool through)
{
    if (auto* window = windowOf (handle))
        if ([window ignoresMouseEvents] != through)
            [window setIgnoresMouseEvents: through];
}

void setFloating (void* handle, bool top)
{
    if (auto* window = windowOf (handle))
    {
        [window setLevel: top ? NSFloatingWindowLevel : NSNormalWindowLevel];
        clearWebViewBackgrounds ((NSView*) handle);   // the WKWebView may have been created since
    }
}
} // namespace rei::overlay
