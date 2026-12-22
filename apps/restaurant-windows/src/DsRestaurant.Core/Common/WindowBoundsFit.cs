namespace DsRestaurant.Core.Common;

public readonly record struct FittedBounds(
    double Left,
    double Top,
    double Width,
    double Height,
    double EffectiveMinWidth,
    double EffectiveMinHeight,
    bool ShouldMaximize
);

/// <summary>
/// Fits window bounds and minimum dimensions inside the current desktop work area so the title bar,
/// maximize/close buttons, and bottom controls never clip off-screen on small or high-DPI laptops.
/// </summary>
public static class WindowBoundsFit
{
    public static FittedBounds Fit(
        double desiredWidth,
        double desiredHeight,
        double minWidth,
        double minHeight,
        double workLeft,
        double workTop,
        double workWidth,
        double workHeight,
        double? savedLeft = null,
        double? savedTop = null,
        double? savedWidth = null,
        double? savedHeight = null)
    {
        double safeWorkWidth = Math.Max(320, workWidth);
        double safeWorkHeight = Math.Max(320, workHeight);

        double effectiveMinWidth = Math.Min(minWidth, Math.Max(320, safeWorkWidth - 16));
        double effectiveMinHeight = Math.Min(minHeight, Math.Max(320, safeWorkHeight - 16));

        bool hasSaved = savedLeft.HasValue && savedTop.HasValue && savedWidth.HasValue && savedHeight.HasValue
                        && savedWidth.Value >= 320 && savedHeight.Value >= 320
                        && double.IsFinite(savedLeft.Value) && double.IsFinite(savedTop.Value)
                        && double.IsFinite(savedWidth.Value) && double.IsFinite(savedHeight.Value);

        double rawWidth = hasSaved ? savedWidth!.Value : desiredWidth;
        double rawHeight = hasSaved ? savedHeight!.Value : desiredHeight;

        double width = Math.Clamp(rawWidth, effectiveMinWidth, safeWorkWidth);
        double height = Math.Clamp(rawHeight, effectiveMinHeight, safeWorkHeight);

        double rawLeft = hasSaved ? savedLeft!.Value : workLeft + (safeWorkWidth - width) / 2.0;
        double rawTop = hasSaved ? savedTop!.Value : workTop + (safeWorkHeight - height) / 2.0;

        double maxLeft = workLeft + Math.Max(0, safeWorkWidth - width);
        double maxTop = workTop + Math.Max(0, safeWorkHeight - height);

        double left = Math.Clamp(rawLeft, workLeft, maxLeft);
        double top = Math.Clamp(rawTop, workTop, maxTop);

        bool shouldMaximize = !hasSaved && (safeWorkWidth <= 1120 || safeWorkHeight <= 680);

        return new FittedBounds(left, top, width, height, effectiveMinWidth, effectiveMinHeight, shouldMaximize);
    }
}
