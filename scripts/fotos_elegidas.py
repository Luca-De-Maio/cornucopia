"""Baja la foto elegida de cada producto, la recorta en 4:5 (900×1125), le aplica el mismo color a todas
(cálido, apagado, negros levantados: estilo editorial) y actualiza public/productos/CREDITOS.md.
Uso: run.sh web/scripts/fotos_elegidas.py <candidatas.json> <elecciones.json>
     run.sh web/scripts/fotos_elegidas.py --grado <foto.jpg> ...   (solo aplica el color a fotos ya bajadas)
elecciones.json: {"slug": indice, ...}  (indice de la hoja de contacto). Los créditos de otros productos se conservan."""
import io, json, re, sys, urllib.request
from pathlib import Path
from PIL import Image, ImageEnhance, ImageOps

def grado(im: Image.Image) -> Image.Image:
    im = ImageEnhance.Color(im).enhance(0.86)
    r, g, b = im.split()
    r = r.point(lambda v: min(255, v * 1.035))
    b = b.point(lambda v: v * 0.95 + 4)
    im = Image.merge("RGB", (r, g, b))
    # curva: negros a 16, altas a 247, contraste medio suave
    lut = [round(16 + (247 - 16) * ((x / 255) ** 0.97)) for x in range(256)]
    return im.point(lut * 3)

dest = Path(__file__).resolve().parents[1] / "public" / "productos"
if sys.argv[1] == "--grado":
    for f in sys.argv[2:]:
        grado(Image.open(f).convert("RGB")).save(f, quality=82, optimize=True, progressive=True); print("grado", f)
    sys.exit()

cand = json.loads(Path(sys.argv[1]).read_text())
pick = json.loads(Path(sys.argv[2]).read_text())
dest.mkdir(exist_ok=True)
LIC = {"cc0": "CC0", "pdm": "Dominio público", "by": "CC BY", "by-sa": "CC BY-SA"}
cred_f = dest / "CREDITOS.md"
prev = {}
if cred_f.exists():
    for l in cred_f.read_text().splitlines():
        m = re.match(r"- \*\*(.+?)\*\*", l)
        if m: prev[m.group(1)] = l
for slug, i in pick.items():
    r = cand[slug][i]
    try:
        raw = urllib.request.urlopen(urllib.request.Request(r["url"], headers={"User-Agent": "verduleria-demo/0.1"}), timeout=40).read()
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
        im = grado(ImageOps.fit(im, (900, 1125), Image.LANCZOS, centering=(0.5, 0.5)))
        im.save(dest / f"{slug}.jpg", quality=82, optimize=True, progressive=True)
        lic = LIC.get(r["license"], r["license"]) + (f" {r['license_version']}" if r["license"] not in ("cc0", "pdm") else "")
        prev[slug] = f"- **{slug}**: «{r['title']}», de {r['creator'] or 'autor desconocido'} ({lic}). {r['foreign_landing_url']}"
        print("ok", slug)
    except Exception as e:
        print("err", slug, e)
head = ["# Créditos de las fotos de producto", "",
        "Fotos de Openverse con licencias que permiten uso comercial. Recortadas a 4:5 y con corrección de color.", ""]
cred_f.write_text("\n".join(head + [prev[k] for k in sorted(prev)]) + "\n")
