"""Arma las fotos finales: recorte (Vision) + fondo de marca. Borra las fotos de productos sin recorte bueno
(esos muestran la ficha con el nombre sobre el mismo fondo) y reescribe CREDITOS.md.
Uso: run.sh web/scripts/fotos_recortadas.py <criba/> <picks.json> <actual/> <slugs de actual separados por coma>"""
import json, re, sys
from pathlib import Path
from PIL import Image, ImageEnhance
sys.path.insert(0, str(Path(__file__).parent))
from componer import componer

C, picks, A, extra = Path(sys.argv[1]), json.loads(Path(sys.argv[2]).read_text()), Path(sys.argv[3]), sys.argv[4].split(",")
pool = json.loads((C / "pool.json").read_text())
dest = Path(__file__).resolve().parents[1] / "public" / "productos"
LIC = {"cc0": "CC0", "pdm": "Dominio público", "by": "CC BY", "by-sa": "CC BY-SA"}
old = {}
for l in (dest / "CREDITOS.md").read_text().splitlines():
    m = re.match(r"- \*\*(.+?)\*\*", l)
    if m: old[m.group(1)] = l
cred, keep = {}, set()
def save(cut, slug):
    cut = cut.convert("RGBA"); a = cut.getchannel("A")
    cut = ImageEnhance.Color(cut.convert("RGB")).enhance(0.9).convert("RGBA"); cut.putalpha(a)
    componer(cut, 0.8).save(dest / f"{slug}.jpg", quality=84, optimize=True, progressive=True); keep.add(slug)
for slug, i in picks.items():
    save(Image.open(C / "cut" / f"{slug}__{i}.png"), slug)
    r = pool[slug][i]
    lic = LIC.get(r["license"], r["license"]) + (f" {r['license_version']}" if r["license"] not in ("cc0", "pdm") else "")
    cred[slug] = f"- **{slug}**: «{r['title']}», de {r['creator'] or 'autor desconocido'} ({lic}). {r['foreign_landing_url']}"
for slug in extra:
    save(Image.open(A / f"{slug}.png"), slug); cred[slug] = old[slug]
for f in dest.glob("*.jpg"):
    if f.stem not in keep: f.unlink()
head = ["# Créditos de las fotos de producto", "",
        "Fotos de Openverse con licencias que permiten uso comercial. Producto recortado y puesto sobre el fondo de la marca.", ""]
(dest / "CREDITOS.md").write_text("\n".join(head + [cred[k] for k in sorted(cred)]) + "\n")
print(len(keep), "fotos")
