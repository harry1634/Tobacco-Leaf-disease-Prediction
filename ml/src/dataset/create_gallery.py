"""Create a local HTML gallery of every image in the TLA dataset."""
import base64
import html
from io import BytesIO
from pathlib import Path

from datasets import load_dataset

CACHE_DIR = Path(__file__).resolve().parents[2] / "data" / "raw"
OUTPUT_PATH = Path(__file__).resolve().parents[2] / "data" / "dataset-gallery.html"


def main() -> None:
    dataset = load_dataset("TamAko783/TPDD_Honglin_CLS", cache_dir=str(CACHE_DIR))
    label_names = dataset["train"].features["label"].names
    split_names = list(dataset.keys())
    cards = []
    counts = {}

    for split_name, split in dataset.items():
        counts[split_name] = len(split)
        for index, row in enumerate(split):
            image = row["image"].convert("RGB")
            image.thumbnail((220, 180))
            image_buffer = BytesIO()
            image.save(image_buffer, format="JPEG", quality=78, optimize=True)
            image_data = base64.b64encode(image_buffer.getvalue()).decode("ascii")

            label = label_names[row["label"]]
            image_path = getattr(row["image"], "filename", "")
            filename = Path(image_path).name if image_path else f"{split_name}-{index:04d}"
            safe_split = html.escape(split_name, quote=True)
            safe_label = html.escape(label, quote=True)
            safe_filename = html.escape(filename)
            cards.append(
                f'<article class="card" data-split="{safe_split}" data-label="{safe_label}">'
                f'<img loading="lazy" src="data:image/jpeg;base64,{image_data}" '
                f'alt="{safe_label}: {safe_filename}">'
                f'<div class="caption"><strong>{html.escape(label)}</strong>'
                f'<span>{html.escape(split_name)} · {safe_filename}</span></div></article>'
            )

    split_options = "".join(
        f'<option value="{html.escape(name, quote=True)}">{html.escape(name)}</option>'
        for name in split_names
    )
    label_options = "".join(
        f'<option value="{html.escape(name, quote=True)}">{html.escape(name)}</option>'
        for name in label_names
    )
    summary = " · ".join(f"{html.escape(name)}: {count}" for name, count in counts.items())
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TLA dataset gallery</title>
<style>
body {{ font: 14px system-ui, sans-serif; margin: 24px; color: #17212b; background: #f5f7f8; }}
h1 {{ margin-bottom: 4px; }}
.summary {{ color: #52616b; margin: 0 0 18px; }}
.filters {{ display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 18px; }}
select, input {{ font: inherit; padding: 8px; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }}
.card {{ overflow: hidden; border: 1px solid #dce2e5; border-radius: 8px; background: white; }}
.card img {{ display: block; width: 100%; height: 180px; object-fit: contain; background: #edf0f1; }}
.caption {{ display: grid; gap: 3px; padding: 9px; }}
.caption span {{ color: #52616b; overflow-wrap: anywhere; }}
</style>
</head>
<body>
<h1>Tobacco Leaf Abnormality dataset</h1>
<p class="summary">{sum(counts.values())} images — {summary}</p>
<div class="filters">
  <label>Split <select id="split"><option value="">All splits</option>{split_options}</select></label>
  <label>Class <select id="label"><option value="">All classes</option>{label_options}</select></label>
  <label>Filename <input id="query" type="search" placeholder="Search filenames"></label>
</div>
<main class="grid">
{''.join(cards)}
</main>
<script>
const filters = ["split", "label", "query"].map(id => document.getElementById(id));
function filterCards() {{
  const [split, label, query] = filters.map(input => input.value.toLowerCase());
  document.querySelectorAll(".card").forEach(card => {{
    const matches = (!split || card.dataset.split.toLowerCase() === split)
      && (!label || card.dataset.label.toLowerCase() === label)
      && (!query || card.textContent.toLowerCase().includes(query));
    card.hidden = !matches;
  }});
}}
filters.forEach(input => input.addEventListener("input", filterCards));
</script>
</body>
</html>
"""
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(page, encoding="utf-8")
    print(f"Gallery created: {OUTPUT_PATH} ({sum(counts.values())} images)")


if __name__ == "__main__":
    main()
