#!/usr/bin/env python3
"""Corre el banco combinatorio en paralelo y resume por familia."""
import json, sys, time, collections, urllib.request
from concurrent.futures import ThreadPoolExecutor

URL = 'https://votolibre.info/panama/api/buscar.php'
BASE = __file__.rsplit('/', 1)[0]
HILOS = 6          # el cuello es la GPU; mas hilos no aceleran


def preguntar(q):
    d = json.dumps({'q': q, 'limite': 5}).encode()
    r = urllib.request.Request(URL, data=d, headers={
        'Content-Type': 'application/json', 'User-Agent': 'vl-pruebas/1.0'})
    with urllib.request.urlopen(r, timeout=60) as resp:
        return json.loads(resp.read())


def evaluar(item):
    try:
        res = preguntar(item['q'])
    except Exception as e:
        return item, None, [f'error: {e}']
    p = res.get('pistas') or {}
    u = p.get('umbral') or {}
    a = p.get('ambito') or {}
    cs = p.get('condiciones') or []
    campos = {c['campo'] for c in cs if c['tipo'] == 'umbral'}
    if u.get('campo'):
        campos.add(u['campo'])
    real = {
        'nivel':   (p.get('niveles') or [None])[0],
        'ganador': next((c['valor'] for c in cs
                         if c['tipo'] == 'ganador' and c['op'] == '=='), None),
        'campo':   None,
        'ambito':  a.get('nombre'),
    }
    fallos = []
    for k, v in (item.get('esp') or {}).items():
        if k == 'campo':
            if v not in campos:
                fallos.append(f'campo {v} no extraido ({sorted(campos) or "nada"})')
        elif k == 'ambito':
            if not real['ambito'] or v.split()[0][:5] not in real['ambito']:
                fallos.append(f'ambito: esperaba {v!r}, dio {real["ambito"]!r}')
        elif real.get(k) != v:
            fallos.append(f'{k}: esperaba {v!r}, dio {real.get(k)!r}')
    return item, res, fallos


def main():
    banco = json.load(open(BASE + '/banco1000.json', encoding='utf-8'))['preguntas']
    if '--muestra' in sys.argv:
        import random; random.seed(1); banco = random.sample(banco, 150)

    t0 = time.time()
    fam = collections.defaultdict(lambda: {'n': 0, 'ok': 0, 'sinres': 0,
                                           'nodesc': 0, 'fallos': []})
    with ThreadPoolExecutor(HILOS) as ex:
        for item, res, fallos in ex.map(evaluar, banco):
            f = fam[item['fam']]
            f['n'] += 1
            if not fallos:
                f['ok'] += 1
            elif len(f['fallos']) < 4:
                f['fallos'].append((item['q'], fallos))
            if res:
                if res.get('modo') == 'no_entendido':
                    f['nodesc'] += 1
                elif not res.get('resultados') and item['fam'] != 'fuera':
                    f['sinres'] += 1

    print(f'\n{"FAMILIA":16}{"N":>5}{"ACIERTO":>10}{"SIN RES":>9}{"NO ENT":>8}')
    print('-' * 50)
    tn = tok = 0
    for k, f in sorted(fam.items(), key=lambda x: x[1]['ok'] / max(1, x[1]['n'])):
        tn += f['n']; tok += f['ok']
        print(f'{k:16}{f["n"]:5}{f["ok"]:5}/{f["n"]:<4}{100*f["ok"]//max(1,f["n"]):3}%'
              f'{f["sinres"]:7}{f["nodesc"]:8}')
    print('-' * 50)
    print(f'{"TOTAL":16}{tn:5}{tok:5}/{tn:<4}{100*tok//max(1,tn):3}%'
          f'        {time.time()-t0:6.0f}s')

    print('\nEJEMPLOS DE FALLO (los peores primero)')
    for k, f in sorted(fam.items(), key=lambda x: x[1]['ok'] / max(1, x[1]['n'])):
        if f['fallos']:
            print(f'\n[{k}]')
            for q, fl in f['fallos'][:3]:
                print(f'   {q[:56]:58} {"; ".join(fl)[:60]}')


if __name__ == '__main__':
    main()
