using System;
using System.Drawing;
using System.Windows.Forms;

namespace OpenChat
{
    // Native WinForms equivalents for the website's fade, pop, hover and
    // entrance motion. The desktop app stays API-only and never hosts a page.
    sealed class MotionValue : IDisposable
    {
        private Timer _timer;
        private Control _owner;
        private Action<float> _update;
        private float _from;
        private float _to;
        private DateTime _started;
        private int _duration;
        private bool _hooked;
        public float Value = 0f;

        public void To(Control owner, float target, int duration, Action<float> update)
        {
            _owner = owner;
            _update = update;
            if (!Theme.Anim || owner == null || owner.IsDisposed || duration < 1)
            {
                Value = target;
                if (_update != null) _update(Value);
                return;
            }
            if (!_hooked)
            {
                owner.Disposed += delegate { Dispose(); };
                _hooked = true;
            }
            if (_timer == null)
            {
                _timer = new Timer();
                _timer.Interval = 15;
                _timer.Tick += Tick;
            }
            _from = Value;
            _to = target;
            _duration = duration;
            _started = DateTime.UtcNow;
            _timer.Start();
        }

        private void Tick(object sender, EventArgs e)
        {
            if (_owner == null || _owner.IsDisposed)
            {
                Dispose();
                return;
            }
            float p = (float)(DateTime.UtcNow - _started).TotalMilliseconds / Math.Max(1, _duration);
            if (p > 1f) p = 1f;
            float eased = 1f - (1f - p) * (1f - p) * (1f - p);
            Value = _from + (_to - _from) * eased;
            if (_update != null) _update(Value);
            if (p >= 1f)
            {
                Value = _to;
                _timer.Stop();
                if (_update != null) _update(Value);
            }
        }

        public void Dispose()
        {
            if (_timer != null)
            {
                _timer.Stop();
                _timer.Dispose();
                _timer = null;
            }
            _owner = null;
            _update = null;
        }
    }

    static class UiMotion
    {
        public static void FadeIn(Form form, int duration)
        {
            if (form == null || form.IsDisposed) return;
            if (!Theme.Anim)
            {
                form.Opacity = 1.0;
                return;
            }
            form.Opacity = 0.0;
            DateTime started = DateTime.UtcNow;
            Timer timer = new Timer();
            timer.Interval = 15;
            timer.Tick += delegate
            {
                if (form.IsDisposed) { timer.Stop(); timer.Dispose(); return; }
                double p = (DateTime.UtcNow - started).TotalMilliseconds / Math.Max(1, duration);
                if (p > 1.0) p = 1.0;
                double eased = 1.0 - (1.0 - p) * (1.0 - p) * (1.0 - p);
                form.Opacity = eased;
                if (p >= 1.0) { form.Opacity = 1.0; timer.Stop(); timer.Dispose(); }
            };
            timer.Start();
        }

        public static void PopIn(Form form, int duration)
        {
            if (form == null || form.IsDisposed) return;
            if (!Theme.Anim) return;
            Point end = form.Location;
            form.Location = new Point(end.X, end.Y + 10);
            form.Opacity = 0.0;
            DateTime started = DateTime.UtcNow;
            Timer timer = new Timer();
            timer.Interval = 15;
            timer.Tick += delegate
            {
                if (form.IsDisposed) { timer.Stop(); timer.Dispose(); return; }
                double p = (DateTime.UtcNow - started).TotalMilliseconds / Math.Max(1, duration);
                if (p > 1.0) p = 1.0;
                double eased = 1.0 - (1.0 - p) * (1.0 - p) * (1.0 - p);
                form.Opacity = eased;
                form.Location = new Point(end.X, end.Y + (int)Math.Round((1.0 - eased) * 10.0));
                if (p >= 1.0) { form.Opacity = 1.0; form.Location = end; timer.Stop(); timer.Dispose(); }
            };
            timer.Start();
        }
    }
}
