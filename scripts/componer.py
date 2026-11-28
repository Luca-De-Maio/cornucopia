"""Pone un recorte (PNG con transparencia) sobre el fondo de la marca, con sombra suave y luz de costado.
Todas las fotos quedan con el mismo fondo, tamaño de sujeto y luz: eso es lo que las hace parecer de la misma sesión.
Uso: run.sh web/scripts/componer.py <recorte.png> <salida.jpg> [escala 0-1]"""
import random, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

W, H = 900, 1125
FONDO = (236, 231, 223)     # hueso, un tono más oscuro que la página (#F4F2F0) para que la ficha se recorte


def fondo() -> Image.Image:
    rnd = random.Random(7)  # misma textura en todas
    bg = Image.new("RGB", (W, H), FONDO)
    # luz de arriba a la izquierda: degradé suave
    g = Image.linear_gradient("L").rotate(-35, expand=True).resize((W, H))
    bg = Image.composite(Image.new("RGB", (W, H), (244, 240, 233)), bg, g.point(lambda v: 255 - v).filter(ImageFilter.GaussianBlur(80)))
    # grano de papel
    noise = Image.effect_noise((W, H), 9).filter(ImageFilter.GaussianBlur(0.6))
    return Image.blend(bg, Image.merge("RGB", (noise,) * 3), 0.035)


def componer(cut: Image.Image, escala: float = 0.72) -> Image.Image:
    cut = cut.convert("RGBA")
    bbox = cut.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    cut = cut.crop(bbox)
    k = min(W * escala / cut.width, H * escala * 0.82 / cut.height)
    cut = cut.resize((max(1, int(cut.width * k)), max(1, int(cut.height * k))), Image.LANCZOS)
    x = (W - cut.width) // 2
    y = int(H * 0.56 - cut.height / 2)
    bg = fondo()
    a = cut.getchannel("A")
    # sombra proyectada hacia abajo a la derecha (luz de arriba a la izquierda)
    sh = Image.new("L", (W, H), 0)
    sh.paste(a, (x + 26, y + 34))
    sh = sh.filter(ImageFilter.GaussianBlur(28)).point(lambda v: int(v * 0.30))
    # sombra de contacto, corta y más oscura, en la base
    base = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(base)
    d.ellipse([x + cut.width * 0.12, y + cut.height - 18, x + cut.width * 0.92, y + cut.height + 22], fill=120)
    base = base.filter(ImageFilter.GaussianBlur(14))
    sombra = ImageChops.lighter(sh, base)
    oscuro = Image.new("RGB", (W, H), (70, 58, 46))
    bg = Image.composite(oscuro, bg, sombra)
    bg.paste(cut, (x, y), cut)
    return bg


if __name__ == "__main__":
    esc = float(sys.argv[3]) if len(sys.argv) > 3 else 0.72
    componer(Image.open(sys.argv[1]), esc).save(sys.argv[2], quality=84, optimize=True, progressive=True)
