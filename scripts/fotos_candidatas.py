"""Busca fotos candidatas por producto en la API oficial de Openverse y arma hojas de contacto para elegir a mano.
Uso: run.sh web/scripts/fotos_candidatas.py <carpeta_salida>
Licencias: solo CC0, dominio público, BY y BY-SA (uso comercial; BY y BY-SA piden crédito)."""
import io, json, sys, time, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw

Q = {
 "ajo":"garlic bulbs","berenjena":"eggplant","boniato":"sweet potato white","cabutia":"kabocha squash","calabaza":"butternut squash",
 "cebolla-morada":"red onions","chaucha":"green beans","choclo":"corn cob husk","coliflor":"cauliflower","morron-amarillo":"yellow bell pepper",
 "papines":"baby potatoes","pepino":"cucumbers","rabanitos":"radishes bunch","remolacha":"beetroot","repollo-blanco":"white cabbage",
 "repollo-rojo":"red cabbage","tomate-cherry":"cherry tomatoes","tomate-cherry-amarillo":"yellow cherry tomatoes","zucchini":"zucchini",
 "batata":"sweet potatoes","brocoli":"broccoli","cebolla":"onions","morron-rojo":"red bell pepper","morron-verde":"green bell pepper",
 "papa":"potatoes","tomate-perita":"roma tomatoes","tomate-redondo":"tomatoes","zanahoria":"carrots","zapallito":"round zucchini",
 "acelga":"swiss chard","akusay":"napa cabbage","albahaca":"basil","apio":"celery","espinaca":"spinach","hinojo":"fennel bulb",
 "kale":"kale","lechuga-criolla":"green leaf lettuce","lechuga-francesa":"lettuce head","lechuga-manteca":"butter lettuce",
 "lechuga-morada":"red leaf lettuce","pak-choi":"bok choy","perejil":"parsley","puerro":"leeks","radicheta":"chicory leaves",
 "rucula":"arugula","verdeo":"spring onions","lechuga":"iceberg lettuce","anana":"pineapple","arandanos":"blueberries",
 "ciruela":"plums","frutilla":"strawberries","kiwi":"kiwi fruit","lima":"limes","mandarina":"mandarins","mango":"mango fruit",
 "manzana-verde":"green apples","melon":"melon","papaya":"papaya","pera":"pears","platano":"plantain","pomelo":"grapefruit",
 "uva-blanca":"green grapes","uva-negra-o-roja":"red grapes","banana":"bananas","limon":"lemons","manzana-roja":"red apples",
 "naranja":"oranges","palta-hass":"avocado","alcaucil":"artichokes","esparragos":"asparagus","flores-comestibles":"edible flowers",
 "granada":"pomegranate","jengibre":"ginger root","maracuya":"passion fruit","repollitos-de-bruselas":"brussels sprouts",
 "aromaticas-atado-mixto":"fresh herbs bunch","brote-de-soja":"bean sprouts","brotes-germinados":"microgreens sprouts",
 "champinones":"button mushrooms","endivias":"endive","girgolas":"oyster mushrooms","huevos-de-codorniz":"quail eggs",
 "jalapeno":"jalapeno peppers","portobello":"portobello mushrooms","huevos":"eggs carton",
}
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": "verduleria-demo/0.1"}
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
meta = {}
slugs = list(Q)
for slug in slugs:
    url = "https://api.openverse.org/v1/images/?" + urllib.parse.urlencode({"q": Q[slug], "license": "cc0,pdm,by,by-sa", "page_size": 12, "mature": "false"})
    try:
        res = json.loads(get(url))["results"]
    except Exception as e:
        print("err", slug, e); res = []
    res = [r for r in res if (r.get("width") or 0) >= 800][:8]
    meta[slug] = [{k: r.get(k) for k in ("id","url","title","creator","creator_url","license","license_version","foreign_landing_url","source","width","height")} for r in res]
    time.sleep(1.1)
(out / "candidatas.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
# hojas de contacto: 6 productos por hoja, 8 miniaturas por fila
T = 150
for s0 in range(0, len(slugs), 6):
    group = slugs[s0:s0+6]
    sheet = Image.new("RGB", (8*T + 170, len(group)*T), "white"); d = ImageDraw.Draw(sheet)
    for gi, slug in enumerate(group):
        d.text((4, gi*T + 60), slug[:22], fill="black")
        for ci, r in enumerate(meta[slug]):
            try:
                im = Image.open(io.BytesIO(get(f"https://api.openverse.org/v1/images/{r['id']}/thumb/"))).convert("RGB")
                im.thumbnail((T-4, T-4)); sheet.paste(im, (170 + ci*T, gi*T))
            except Exception as e:
                pass
            d.rectangle([170+ci*T, gi*T, 170+ci*T+18, gi*T+14], fill="yellow"); d.text((174+ci*T, gi*T+1), str(ci), fill="black")
    sheet.save(out / f"hoja-{s0//6:02d}.jpg", quality=80)
    print("hoja", s0//6, group)
