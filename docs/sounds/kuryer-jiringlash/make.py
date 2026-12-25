"""DS Kuryer: 4 original "order found" ringtones + the DS Admin emergency one. Run: python make.py  (needs numpy + ffmpeg)
Writes <name>.ogg (one cycle, for res/raw, loopable) and <name>.mp3 (3 cycles, for listening)."""
import subprocess, wave, os
import numpy as np
SR = 44100
rng = np.random.default_rng(7)
def f(m): return 440 * 2 ** ((m - 69) / 12)          # MIDI note -> Hz
def t_(d): return np.arange(int(SR * d)) / SR
def edge(x, a=.002, r=.012):
    n = len(x); i = np.arange(n)
    return x * np.minimum(1, i / (SR * a)) * np.minimum(1, (n - i) / (SR * r))
def mallet(m, d=.7):                                  # wood/glass key, struck
    t, h = t_(d), f(m)
    x = np.sin(2*np.pi*h*t)*np.exp(-t*6) + .55*np.sin(2*np.pi*2*h*t)*np.exp(-t*9) \
        + .4*np.sin(2*np.pi*3.98*h*t)*np.exp(-t*22)
    x[:int(.006*SR)] += .35*rng.standard_normal(int(.006*SR))
    return edge(x)
def bell(m, d=1.0):                                   # bright FM bell
    t, h = t_(d), f(m)
    mod = 2.2*np.exp(-t*7)*np.sin(2*np.pi*2.0*h*t)
    return edge((np.sin(2*np.pi*h*t + mod) + .5*np.sin(2*np.pi*2*h*t))*np.exp(-t*4.2))
def pluck(m, d=.3):                                   # synth pluck, harmonics fade out
    t, h = t_(d), f(m)
    x = sum(np.sin(2*np.pi*k*h*t)/k*np.exp(-t*(5+3.2*k)) for k in range(1, 8) if k*h < 9000)
    return edge(x)
def beep(m, d):                                       # steady tone, 6 harmonics: hard to mask
    t, h = t_(d), f(m)
    a = [1, .7, .55, .35, .2, .12]
    return edge(sum(a[k-1]*np.sin(2*np.pi*k*h*t) for k in range(1, 7) if k*h < 9000), .004, .02)
def mix(length, notes):
    out = np.zeros(int(SR*length))
    for at, s, g in notes:
        i = int(at*SR); s = s[:len(out)-i]; out[i:i+len(s)] += g*s
    return edge(out, .001, .03)

def tomchi():      # rising glass/wood arpeggio, played twice, second time ends higher
    n = []
    for base, seq in ((0, (76, 79, 83, 88)), (.95, (76, 79, 83, 91))):
        for i, m in enumerate(seq):
            n += [(base+i*.115, mallet(m), 1), (base+i*.115, mallet(m-12), .35)]
        n.append((base+.56, mallet(seq[-1]), .8))
    return mix(2.4, n)
def qongiroq():    # "ding-dong" doorbell feel: three quick pairs
    n = []
    for i in range(3):
        b = i*.5
        n += [(b, bell(88), 1), (b+.17, bell(83), 1), (b, bell(76), .3)]
    n.append((1.5, bell(88, 1.0), 1)); n.append((1.5, bell(92, 1.0), .6))
    return mix(2.6, n)
def ritm():        # upbeat syncopated ringtone riff, 132 bpm
    s = 60/132/4
    riff = [(0,81),(2,81),(3,85),(5,88),(6,85),(8,86),(10,86),(11,90),(13,93),(14,90)]
    n = []
    for st, m in riff:
        n += [(st*s, pluck(m), 1), (st*s, pluck(m-12), .5)]
    for st, m in ((0,69),(4,69),(8,74),(12,74)): n.append((st*s, pluck(m, .35), .8))
    for st in range(0, 16, 2):
        c = np.diff(rng.standard_normal(int(.03*SR)+1)); n.append((st*s, edge(c*np.exp(-t_(.03)[:len(c)]*120)), .3))
    n += [(16*s, pluck(93,.5), 1), (16*s, pluck(88,.5), .7), (16*s, pluck(81,.5), .7)]
    return mix(2.6, n)
def signal():      # street-noise proof: bursts of fast pulses, two pitches
    n = []; at = 0
    for burst in ((81, 81, 88), (81, 81, 88), (83, 83, 90, 90)):
        for m in burst:
            n.append((at, beep(m, .085), 1)); at += .115
        at += .17
    return mix(2.1, n)
def admin():       # DS Admin emergency: falling minor call, bell on top of a rich tone; courier sounds all rise
    n = []
    for b in (0, .95):
        for at, m, d in ((0, 88, .11), (.15, 88, .11), (.30, 84, .16), (.50, 81, .34)):
            n += [(b+at, beep(m, d), .75), (b+at, bell(m, .6), .8), (b+at, beep(m-12, d), .3)]
    return mix(2.4, n)
def current():     # what the app plays now (hornPcm), for comparison only
    def b(d):
        t = t_(d); return edge((np.sin(2*np.pi*420*t)+np.sin(2*np.pi*520*t)+.35*np.sin(2*np.pi*840*t))/2.35, .004, .03)
    return np.concatenate([b(.2), np.zeros(int(.09*SR)), b(.45)])

def aweight(x):
    X = np.fft.rfft(x); q = np.fft.rfftfreq(len(x), 1/SR); q2 = q*q + 1e-9
    a = 12194**2*q2*q2/((q2+20.6**2)*np.sqrt((q2+107.7**2)*(q2+737.9**2))*(q2+12194**2))*1.2589
    return X*a, q
def master(x):     # gentle saturation = louder on a small speaker without clipping
    x = x/np.max(np.abs(x)); x = np.tanh(2.0*x); return x/np.max(np.abs(x))*.89
def stats(name, x):
    X, q = aweight(x); p = np.abs(X)**2
    y = np.fft.irfft(X*(1/np.sqrt(1+(700/np.maximum(q, 1))**4)), len(x))    # rough phone-speaker roll-off
    w = int(.2*SR); e = np.convolve(y*y, np.ones(w)/w, 'valid').max()
    print(f"{name:16s} {len(x)/SR:.2f}s peak {20*np.log10(np.abs(x).max()):.1f} dBFS  loudest 0.2s via small speaker {10*np.log10(e):6.1f} dBA  strongest {q[p.argmax()]:.0f} Hz  600-4000Hz {p[(q>=600)&(q<=4000)].sum()/p.sum()*100:.0f}%")
def write(name, x):
    raw = name+'.wav'
    def enc(sig, out, *a):
        with wave.open(raw, 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((sig*32767).astype('<i2').tobytes())
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, *a, out], check=True)
    enc(x, name+'.ogg', '-c:a', 'libvorbis', '-q:a', '6')
    enc(np.tile(x, 3), name+'.mp3', '-c:a', 'libmp3lame', '-b:a', '192k')
    os.remove(raw)
if __name__ == '__main__':
    stats('HOZIRGI', current()*.95)
    for name, fn in (('1-tomchi', tomchi), ('2-qongiroq', qongiroq), ('3-ritm', ritm), ('4-signal', signal), ('admin-favqulodda', admin)):
        x = master(fn()); stats(name, x); write(name, x)
