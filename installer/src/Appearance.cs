using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using Microsoft.Win32;

namespace FileMindSetup
{
    internal static class Appearance
    {
        public const string Ink = "Ink", Muted = "Muted", Surface = "Surface", Rail = "Rail",
            Line = "Line", Accent = "Accent", Primary = "Primary", Soft = "Soft", Hover = "Hover",
            Success = "Success", Danger = "Danger", Track = "Track", White = "White";
        public const int Fast = 120, Page = 220, Complete = 720;
        static readonly string[] Keys = { Ink, Muted, Surface, Rail, Line, Accent, Primary, Soft, Hover, Success, Danger, Track, White };
        static readonly string[] Light = { "#141821","#535A69","#FFFFFF","#F5F6F9","#DEE2EB","#315CFD","#315CFD","#EEF2FF","#E9EDF6","#1D7254","#B13140","#E8EBF3","#FFFFFF" };
        static readonly string[] Dark = { "#F2F3F7","#AEB6C7","#191C24","#141720","#363B4B","#91A4FF","#315CFD","#232C4A","#282D3D","#79CFAC","#FF98A5","#303648","#FFFFFF" };
        public static bool Animate { get { return SystemParameters.ClientAreaAnimation && !SystemParameters.HighContrast; } }

        public static void SetTheme(ResourceDictionary resources, int theme)
        {
            bool dark = theme == 2;
            if (theme == 0)
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                    dark = key != null && (int?)key.GetValue("AppsUseLightTheme") == 0;
            }
            for (int i = 0; i < Keys.Length; i++)
            {
                var brush = new SolidColorBrush((Color)ColorConverter.ConvertFromString((dark ? Dark : Light)[i]));
                brush.Freeze();
                resources[Keys[i]] = brush;
            }
            if (SystemParameters.HighContrast)
            {
                foreach (string key in new[] { Ink, Muted, Line, Accent, Success, Danger }) resources[key] = SystemColors.WindowTextBrush;
                foreach (string key in new[] { Surface, Rail, Soft, Hover, Track }) resources[key] = SystemColors.WindowBrush;
                resources[Primary] = SystemColors.HighlightBrush;
                resources[White] = SystemColors.HighlightTextBrush;
            }
        }

        public static T Paint<T>(T element, DependencyProperty property, string key) where T : FrameworkElement
        {
            element.SetResourceReference(property, key);
            return element;
        }

        public static TextBlock Text(string value, double size, string color = Ink, bool strong = false)
        {
            return Paint(new TextBlock { Text = value, FontSize = size, TextWrapping = TextWrapping.Wrap,
                FontWeight = strong ? FontWeights.SemiBold : FontWeights.Normal, LineHeight = size * 1.47,
                LineStackingStrategy = LineStackingStrategy.BlockLineHeight }, TextBlock.ForegroundProperty, color);
        }

        public static Border PanelBorder(string background, string outline, int radius)
        {
            var border = new Border { CornerRadius = new CornerRadius(radius) };
            if (background != null) Paint(border, Border.BackgroundProperty, background);
            if (outline != null)
            {
                Paint(border, Border.BorderBrushProperty, outline);
                border.BorderThickness = new Thickness(1);
            }
            return border;
        }

        public static Button Button(string label, bool primary, Action action, bool compact = false)
        {
            var button = new Button { Content = label, FontSize = compact ? 12 : 13, Height = compact ? 30 : 38,
                MinWidth = compact ? 0 : 90, Padding = new Thickness(compact ? 9 : 15, 0, compact ? 9 : 15, 0),
                FocusVisualStyle = null, FontWeight = FontWeights.SemiBold, Cursor = System.Windows.Input.Cursors.Hand };
            var border = new FrameworkElementFactory(typeof(Border), "Shell");
            border.SetValue(Border.CornerRadiusProperty, new CornerRadius(8));
            border.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            border.SetResourceReference(Border.BackgroundProperty, primary ? Primary : Surface);
            border.SetResourceReference(Border.BorderBrushProperty, primary ? Primary : Line);
            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            presenter.SetValue(FrameworkElement.MarginProperty, new TemplateBindingExtension(Control.PaddingProperty));
            border.AppendChild(presenter);
            var template = new ControlTemplate(typeof(Button)) { VisualTree = border };
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(primary ? UIElement.OpacityProperty : Border.BackgroundProperty,
                primary ? (object).88 : new DynamicResourceExtension(Hover), "Shell"));
            var press = new Trigger { Property = ButtonBase.IsPressedProperty, Value = true };
            press.Setters.Add(new Setter(UIElement.OpacityProperty, .75, "Shell"));
            var focus = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focus.Setters.Add(new Setter(Border.BorderBrushProperty, new DynamicResourceExtension(Accent), "Shell"));
            focus.Setters.Add(new Setter(Border.BorderThicknessProperty, new Thickness(2), "Shell"));
            var disabled = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
            disabled.Setters.Add(new Setter(UIElement.OpacityProperty, .44, "Shell"));
            template.Triggers.Add(hover);
            template.Triggers.Add(press);
            template.Triggers.Add(focus);
            template.Triggers.Add(disabled);
            button.Template = template;
            Paint(button, Control.ForegroundProperty, primary ? White : Ink);
            button.Click += (sender, e) => action();
            return button;
        }

        public static CheckBox Check(string label, bool selected)
        {
            var box = new CheckBox { Content = label, IsChecked = selected, FontSize = 13,
                Cursor = System.Windows.Input.Cursors.Hand, FocusVisualStyle = null, Height = 27 };
            Paint(box, Control.ForegroundProperty, Ink);
            var row = new FrameworkElementFactory(typeof(StackPanel));
            row.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal);
            var outline = new FrameworkElementFactory(typeof(Border), "Box");
            outline.SetValue(Border.CornerRadiusProperty, new CornerRadius(5));
            outline.SetValue(Border.BorderThicknessProperty, new Thickness(1));
            outline.SetValue(FrameworkElement.HeightProperty, 18.0);
            outline.SetValue(FrameworkElement.WidthProperty, 18.0);
            outline.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            outline.SetResourceReference(Border.BorderBrushProperty, Line);
            outline.SetResourceReference(Border.BackgroundProperty, Surface);
            var mark = new FrameworkElementFactory(typeof(Path), "Mark");
            mark.SetValue(Path.DataProperty, Geometry.Parse("M 0,4 L 3,7 L 9,0"));
            mark.SetValue(Shape.StrokeThicknessProperty, 1.7);
            mark.SetResourceReference(Shape.StrokeProperty, White);
            mark.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            mark.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            mark.SetValue(UIElement.OpacityProperty, 0.0);
            outline.AppendChild(mark);
            row.AppendChild(outline);
            var content = new FrameworkElementFactory(typeof(ContentPresenter));
            content.SetValue(FrameworkElement.MarginProperty, new Thickness(9,0,0,0));
            content.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
            row.AppendChild(content);
            var template = new ControlTemplate(typeof(CheckBox)) { VisualTree = row };
            var check = new Trigger { Property = ToggleButton.IsCheckedProperty, Value = true };
            check.Setters.Add(new Setter(Border.BackgroundProperty, new DynamicResourceExtension(Primary), "Box"));
            check.Setters.Add(new Setter(Border.BorderBrushProperty, new DynamicResourceExtension(Primary), "Box"));
            check.Setters.Add(new Setter(UIElement.OpacityProperty, 1.0, "Mark"));
            template.Triggers.Add(check);
            var focus = new Trigger { Property = UIElement.IsKeyboardFocusedProperty, Value = true };
            focus.Setters.Add(new Setter(Border.BorderThicknessProperty, new Thickness(2), "Box"));
            focus.Setters.Add(new Setter(Border.BorderBrushProperty, new DynamicResourceExtension(Accent), "Box"));
            template.Triggers.Add(focus);
            box.Template = template;
            return box;
        }

        public static void Enter(FrameworkElement element, int ms = Page, double distance = 7)
        {
            if (!Animate) return;
            element.BeginAnimation(UIElement.OpacityProperty, Motion(0, 1, ms));
            var slide = new TranslateTransform(0, distance);
            element.RenderTransform = slide;
            slide.BeginAnimation(TranslateTransform.YProperty, Motion(distance, 0, ms));
        }

        public static DoubleAnimation Motion(double start, double end, int ms)
        {
            return new DoubleAnimation(start, end, TimeSpan.FromMilliseconds(ms)) {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
            };
        }

        public static FrameworkElement ResultMark(bool success)
        {
            var canvas = new Canvas { Width = 64, Height = 64, HorizontalAlignment = HorizontalAlignment.Left };
            var circle = Paint(new Ellipse { Width = 58, Height = 58, StrokeThickness = 2 }, Shape.StrokeProperty,
                success ? Success : Danger);
            Canvas.SetLeft(circle, 3);
            Canvas.SetTop(circle, 3);
            var mark = Paint(new Path { Data = Geometry.Parse(success ? "M 20,33 L 29,42 L42,24" : "M 32,20 L 32,36 M 32,43 L 32,44"),
                StrokeThickness = 3, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round,
                StrokeDashCap = PenLineCap.Round, StrokeLineJoin = PenLineJoin.Round }, Shape.StrokeProperty, success ? Success : Danger);
            canvas.Children.Add(circle);
            canvas.Children.Add(mark);
            if (Animate)
            {
                if (success)
                {
                    circle.StrokeDashArray = new DoubleCollection { 92, 92 };
                    circle.BeginAnimation(Shape.StrokeDashOffsetProperty, Motion(92, 0, 520));
                    mark.StrokeDashArray = new DoubleCollection { 16, 16 };
                    var draw = Motion(16, 0, 330);
                    draw.BeginTime = TimeSpan.FromMilliseconds(Complete - 330);
                    draw.FillBehavior = FillBehavior.HoldEnd;
                    mark.StrokeDashOffset = 16;
                    mark.BeginAnimation(Shape.StrokeDashOffsetProperty, draw);
                }
                else Enter(canvas, 240, 3);
            }
            return canvas;
        }
    }
}
