from pathlib import Path
from PIL import Image

inputs = sorted(Path(".render/frames").glob("*.png"))
if len(inputs) != 96:
    raise ValueError(f"Expected 96 frames, found {len(inputs)}")

with Image.open(inputs[0]) as first:
    width, height = first.size
sheet = Image.new("RGB", (width * 4, height * 4))
for index, path in enumerate(inputs[::6]):
    with Image.open(path) as frame:
        sheet.paste(frame.convert("RGB"), (index % 4 * width, index // 4 * height))
palette = sheet.quantize(colors=192, method=Image.Quantize.MEDIANCUT)
frames = []
for path in inputs:
    with Image.open(path) as frame:
        frames.append(frame.convert("RGB").quantize(palette=palette, dither=Image.Dither.NONE))

output = Path("assets/avatar.gif")
output.parent.mkdir(exist_ok=True)
temporary = Path(".render/avatar.gif")
frames[0].save(temporary, save_all=True, append_images=frames[1:], loop=0, duration=90, optimize=True)
with Image.open(temporary) as animation:
    if animation.size != (width, height) or animation.n_frames != 96 or animation.info.get("loop") != 0:
        raise ValueError("Invalid animated GIF")
temporary.replace(output)
print(f"Created {width} × {height} animated GIF ({output.stat().st_size:,} bytes).")
