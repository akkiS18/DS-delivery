"""Soft, warm ringtones for DS Kuryer + DS Admin. Run: python make.py (numpy + ffmpeg).
.ogg = one loopable cycle for res/raw, .mp3 = 3 cycles for listening."""
import subprocess, wave, os, glob
import numpy as np
SR = 44100; rng = np.random.default_rng(3)
def f(m): return 440*2**((m-69)/12)
def T(d): return np.arange(int(SR*d))/SR
def env(t, a, tau): return (1-np.exp(-t/a))*np.exp(-t/tau)          # rounded attack: no click
def marimba(m, d=1.1):
    t, h = T(d), f(m)
    return np.sin(2*np.pi*h*t)*env(t, .003, .28) + .16*np.sin(2*np.pi*3.93*h*t)*env(t, .002, .035)
def kalimba(m, d=1.6):
    t, h = T(d), f(m)
    return np.sin(2*np.pi*h*t)*env(t, .003, .45) + .18*np.sin(2*np.pi*2*h*t)*env(t, .003, .2) + .06*np.sin(2*np.pi*5.4*h*t)*env(t, .002, .03)
def epiano(m, d=1.6, tau=.6):                                      # Rhodes-like
    t, h = T(d), f(m)
    x = np.sin(2*np.pi*h*t + .7*np.exp(-t*5)*np.sin(2*np.pi*h*t)) + .1*np.sin(2*np.pi*2*h*t)
    return x*env(t, .005, tau)*(1+.06*np.sin(2*np.pi*4.5*t))
def harp(m, d=1.8):                                                # plucked nylon string
    t, h = T(d), f(m)
    return sum(np.sin(2*np.pi*k*h*t)*np.sin(np.pi*k*.35)/k**1.7*env(t, .003, .55/k**.8) for k in range(1, 7))
def mix(L, notes):
    out = np.zeros(int(SR*L))
    for at, s, g in notes:
        i = int(at*SR); s = s[:len(out)-i]; out[i:i+len(s)] += g*s
    return out
def lowpass(x, fc):
    X = np.fft.rfft(x, len(x)+SR); q = np.fft.rfftfreq(len(x)+SR, 1/SR)
    return np.fft.irfft(X/np.sqrt(1+(q/fc)**6))[:len(x)]
def room(x, wet=.16, tau=.16):                                      # small room
    t = T(.7); ir = lowpass(rng.standard_normal(len(t))*np.exp(-t/tau), 2200); ir /= np.sqrt((ir**2).sum())
    N = len(x)+len(ir); return x + wet*np.fft.irfft(np.fft.rfft(x, N)*np.fft.rfft(ir, N), N)[:len(x)]

def marimba_r():                                                   # G major pentatonic, bouncing
    n = []
    for at, m, g in ((0,67,.9),(.16,71,.85),(.32,74,.9),(.48,79,1),(.80,76,.8),(.96,79,1),(1.44,74,.7),(1.60,79,.9)):
        n += [(at, marimba(m), g), (at, marimba(m-12), .35*g)]
    return mix(3.0, n)
def kalimba_r():                                                   # calm question - answer
    n = [(at, kalimba(m), g) for at, m, g in ((0,72,.9),(.2,76,.85),(.4,79,1),(.9,77,.8),(1.1,76,.8),(1.3,79,1))]
    return mix(3.2, n+[(0, kalimba(60), .4), (.9, kalimba(65), .4), (1.3, kalimba(64), .4)])
def piano_r():                                                     # two warm chords, like an incoming call
    n = []
    for at, ch, g in ((0,(62,69,73,78),.8),(.36,(62,69,73,78),.6),(.72,(64,71,74,79),.95),(1.5,(64,71,74,81),.7)):
        n += [(at+i*.018, epiano(m), g*(.7 if i < 3 else 1)) for i, m in enumerate(ch)]
    return mix(3.2, n)
def harp_r():                                                      # rising harp roll, resolved
    n = [(i*.09, harp(m), .8) for i, m in enumerate((60,64,67,72,76))]
    n += [(1.0+i*.09, harp(m), .85) for i, m in enumerate((65,69,72,77,79))] + [(1.62, harp(76), .9)]
    return mix(3.2, n)
def admin_r():                                                     # serious, falling minor, no shrillness
    n = []
    for b in (0, 1.15):
        for at, m, g in ((0,74,1),(.2,74,.9),(.4,69,1),(.62,65,.95)):
            n += [(b+at, epiano(m, 1.2, .32), g), (b+at, marimba(m), .45*g), (b+at, epiano(m-12, 1.2, .3), .4*g)]
    return mix(2.9, n)

def finish(x):
    x = lowpass(room(x), 3200); n = len(x); k = int(.35*SR); x[-k:] *= np.cos(np.linspace(0, np.pi/2, k))**2
    return x/np.abs(x).max()*.8
def sharp(x):   # A-weighted energy share where the ear hurts (above 2 kHz), and RMS density
    p = np.abs(np.fft.rfft(x))**2; q = np.fft.rfftfreq(len(x), 1/SR)
    q2 = q*q+1e-9; a = 12194**2*q2*q2/((q2+20.6**2)*np.sqrt((q2+107.7**2)*(q2+737.9**2))*(q2+12194**2)); p = p*a*a
    return f"above 2 kHz {p[q>2000].sum()/p.sum()*100:5.1f}%  centre {(p*q).sum()/p.sum():5.0f} Hz  rms {10*np.log10((x*x).mean()):.1f} dB"
def write(name, x):
    def enc(sig, out, *a):
        with wave.open('tmp.wav', 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((sig*32767).astype('<i2').tobytes())
        subprocess.run(['ffmpeg','-v','error','-y','-i','tmp.wav',*a,out], check=True); os.remove('tmp.wav')
    enc(x, name+'.ogg', '-c:a','libvorbis','-q:a','6'); enc(np.tile(x,3), name+'.mp3', '-c:a','libmp3lame','-b:a','192k')
if __name__ == '__main__':
    for p in sorted(glob.glob('../kuryer-jiringlash/*.ogg')):
        r = subprocess.run(['ffmpeg','-v','error','-i',p,'-f','s16le','-ac','1','-ar',str(SR),'-'], capture_output=True).stdout
        print('OLD', f"{os.path.basename(p):22s}", sharp(np.frombuffer(r,'<i2')/32768))
    for name, fn in (('A-marimba',marimba_r),('B-kalimba',kalimba_r),('C-iliq-pianino',piano_r),('D-arfa',harp_r),('admin-jiddiy',admin_r)):
        x = finish(fn()); print('NEW', f"{name:22s}", sharp(x)); write(name, x)
