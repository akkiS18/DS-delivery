using DsRestaurant.Core.Common;
using FluentAssertions;
using Xunit;

namespace DsRestaurant.Core.Tests;

public class WindowBoundsFitTests
{
    [Theory]
    [InlineData(0, 0, 1366, 728, false)]   // 1366x768 @ 100%
    [InlineData(0, 0, 1092, 574, true)]    // 1366x768 @ 125%
    [InlineData(0, 0, 910, 472, true)]     // 1366x768 @ 150%
    [InlineData(0, 0, 1920, 1040, false)]  // 1920x1080 @ 100%
    public void Fit_WithoutSavedBounds_AlwaysStaysInsideWorkArea(
        double workLeft,
        double workTop,
        double workWidth,
        double workHeight,
        bool expectedMaximize)
    {
        var fit = WindowBoundsFit.Fit(
            desiredWidth: 1160,
            desiredHeight: 720,
            minWidth: 760,
            minHeight: 520,
            workLeft: workLeft,
            workTop: workTop,
            workWidth: workWidth,
            workHeight: workHeight);

        fit.Left.Should().BeGreaterThanOrEqualTo(workLeft);
        fit.Top.Should().BeGreaterThanOrEqualTo(workTop);
        (fit.Left + fit.Width).Should().BeLessThanOrEqualTo(workLeft + workWidth);
        (fit.Top + fit.Height).Should().BeLessThanOrEqualTo(workTop + workHeight);
        fit.EffectiveMinWidth.Should().BeLessThanOrEqualTo(workWidth);
        fit.EffectiveMinHeight.Should().BeLessThanOrEqualTo(workHeight);
        fit.ShouldMaximize.Should().Be(expectedMaximize);
    }

    [Fact]
    public void Fit_WithOffscreenSavedBounds_ClampsBackIntoVisibleWorkArea()
    {
        // Saved on an unplugged second monitor to the right and slightly above
        var fit = WindowBoundsFit.Fit(
            desiredWidth: 1160,
            desiredHeight: 720,
            minWidth: 760,
            minHeight: 520,
            workLeft: 0,
            workTop: 0,
            workWidth: 1366,
            workHeight: 728,
            savedLeft: 2400,
            savedTop: -120,
            savedWidth: 1600,
            savedHeight: 900);

        fit.Left.Should().BeGreaterThanOrEqualTo(0);
        fit.Top.Should().Be(0);
        fit.Width.Should().BeLessThanOrEqualTo(1366);
        fit.Height.Should().BeLessThanOrEqualTo(728);
        (fit.Left + fit.Width).Should().BeLessThanOrEqualTo(1366);
        (fit.Top + fit.Height).Should().BeLessThanOrEqualTo(728);
        fit.ShouldMaximize.Should().BeFalse();
    }
}
