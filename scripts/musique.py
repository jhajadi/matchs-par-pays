# Fond musical synthétique (aucun droit d'auteur) : python3 musique.py sortie.wav durée_en_secondes
import sys, wave, numpy as np
out_path = sys.argv[1]; dur = float(sys.argv[2])
sr = 44100; bpm = 112; b = 60 / bpm
n = int(sr * dur); out = np.zeros(n); rng = np.random.default_rng(7)
def add(sig, start):
    i = int(start * sr); j = min(n, i + len(sig))
    if i < n: out[i:j] += sig[:j - i]
def kick():
    L = int(0.35 * sr); t = np.arange(L) / sr; f = 40 + 100 * np.exp(-t * 25)
    return np.sin(2 * np.pi * np.cumsum(f) / sr) * np.exp(-t * 9) * 0.9
def noise(L, dec):
    s = np.diff(rng.standard_normal(int(L * sr)), prepend=0)
    return s * np.exp(-np.arange(len(s)) / sr * dec)
def tone(f, L, vol, kind="saw"):
    t = np.arange(int(L * sr)) / sr
    w = (2 * ((t * f) % 1) - 1) if kind == "saw" else np.sign(np.sin(2 * np.pi * f * t))
    return w * np.exp(-t * 2.2) * vol
bass = [55, 43.65, 49, 41.2]
chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 207.7, 246.9]]
for i in range(int(dur / b)):
    s = i * b; bar = (i // 4) % 4
    add(kick(), s)
    if i % 2: add(noise(0.2, 18) * 0.35, s)
    add(noise(0.05, 60) * 0.18, s + b / 2)
    add(tone(bass[bar], b * 0.9, 0.22), s); add(tone(bass[bar] * 2, b * 0.4, 0.08), s + b / 2)
    if i % 4 == 0:
        for f in chords[bar]: add(tone(f, b * 3.6, 0.045, "sq"), s)
out = np.tanh(out * 1.2) * 0.6
fl = int(2.5 * sr); out[-fl:] *= np.linspace(1, 0, fl); out[:int(0.3 * sr)] *= np.linspace(0, 1, int(0.3 * sr))
w = wave.open(out_path, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
w.writeframes((out * 32767).astype(np.int16).tobytes()); w.close()
