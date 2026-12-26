"""python viewer/make-flame.py : write viewer/flame/index.html from the hero page (same code, other words and buttons)."""
import os, re; d = os.path.dirname(os.path.abspath(__file__)); s = open(d + '/index.html').read()
def r(a, b):
    global s; assert a in s, a; s = s.replace(a, b)
r('Green cloak swordsman', 'Flame coat fighter'); r("load('hero.glb'", "load('flame.glb'"); r('3D model of the swordsman', '3D model of the fighter')
s = re.sub(r'(<meta name="claude:search" content=")[^"]*', r'\1Interactive 3D viewer of an anime fighter with red hair, amber eyes, a horned skull on one shoulder and a long black coat with flames at the hem. Drag to turn him, pinch to zoom, and play five animations: idle, walk, run, hit and fall.', s)
s, n = re.subn(r'const CLIPS = \[.*\];', "const CLIPS = [['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run'], ['hit', 'Hit', 'idle'], ['fall', 'Fall']];", s); assert n == 1
r('--top:light-dark(#e9f3ef,#1d3a45);--mid:light-dark(#9fc3c9,#17303a);--low:light-dark(#4f7f86,#0c1c23)', '--top:light-dark(#f6ece4,#40262a);--mid:light-dark(#dcb8a6,#2e1a1f);--low:light-dark(#a06a60,#180d11)')
r('vec3(.62,.95,.86) * rim * .24', 'vec3(1.,.42,.20) * rim * .10'); r('vec3(.075,.080,.135) * hair', 'vec3(.20,.045,.040) * hair'); r('rgba(6,24,28', 'rgba(30,10,8'); r('fill="#0d3a3c"', 'fill="#5a2420"')  # warm light
r('repeat(4,1fr)', 'repeat(5,1fr)'); open(d + '/flame/index.html', 'w').write(s)
