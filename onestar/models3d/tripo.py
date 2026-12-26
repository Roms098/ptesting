"""Turn reference views into rigged, animated GLB files with Tripo (openapi.tripo3d.ai).

    python tripo.py balance
    python tripo.py make IN_DIR OUT_DIR name [name...]   # IN_DIR holds {name}_front.png, _right.png, _back.png

The key is never read from a file: set TRIPO_API_KEY, or leave the dummy value when a proxy adds the real one.
Every finished step is written to OUT_DIR/{name}.json, so running it again never pays for a step twice.
"""
import asyncio, json, os, sys
from pathlib import Path
os.environ.setdefault('TRIPO_DISABLE_GEO_DETECTION', '1')          # the SDK would otherwise look up our IP address
from tripo3d import TripoClient

KEY = os.environ.get('TRIPO_API_KEY', 'tsk_dummy')
CLIPS = ['preset:idle', 'preset:walk', 'preset:run', 'preset:slash', 'preset:hurt']


async def make(cl, name, src, out):
    log = out / f'{name}.json'; st = json.loads(log.read_text()) if log.exists() else {}
    async def step(key, start):
        if key not in st: st[key] = await start(); log.write_text(json.dumps(st, indent=1))
        task = await cl.wait_for_task(st[key], polling_interval=5, timeout=1500)
        print(name, key, task.status, flush=True)
        if str(getattr(task.status, 'value', task.status)) != 'success': st['failed_' + key] = st.pop(key); log.write_text(json.dumps(st, indent=1)); raise RuntimeError(f'{name}: {key} failed')
        got = await cl.download_task_models(task, str(out / name / key)); print(name, key, {k: v for k, v in got.items() if v}, flush=True); return task
    (out / name).mkdir(parents=True, exist_ok=True); view = lambda v: str(src / f'{name}_{v}.png')
    await step('model', lambda: cl.multiview_to_model([view('front'), None, view('back'), view('right')], texture_quality='detailed', geometry_quality='detailed'))
    await step('rig', lambda: cl.rig(st['model'], model='v2.5-20260210', rig_type='biped', out_format='glb'))
    await step('clips', lambda: cl.retarget(st['rig'], animations=CLIPS, out_format='glb', export_with_geometry=True))


async def main(cmd, *a):
    async with TripoClient(api_key=KEY) as cl:
        if cmd == 'balance': print(await cl.get_balance()); return
        src, out = Path(a[0]), Path(a[1]); out.mkdir(parents=True, exist_ok=True)
        for r in await asyncio.gather(*(make(cl, n, src, out) for n in a[2:]), return_exceptions=True): r and print('ERROR', r)

if __name__ == '__main__': asyncio.run(main(*sys.argv[1:]))
