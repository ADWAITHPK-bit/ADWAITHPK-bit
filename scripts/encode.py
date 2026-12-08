from pathlib import Path
from PIL import Image

inputs = sorted(Path(".render/frames").glob("*.png"))
if len(inputs) != 96:
    raise ValueError(f"Expected 96 frames, found {len(inputs)}")

frame_count = 72
paths = [inputs[index * len(inputs) // frame_count] for index in range(frame_count)]
with Image.open(paths[0]) as first:
    ratio = min(1, 420 / max(first.size))
    size = tuple(max(1, round(length * ratio)) for length in first.size)
width, height = size

def rgb_frame(path):
    with Image.open(path) as frame:
        return frame.convert("RGB").resize(size, Image.Resampling.LANCZOS)

sheet = Image.new("RGB", (width * 4, height * 4))
for index, path in enumerate(paths[::5]):
    sheet.paste(rgb_frame(path), (index % 4 * width, index // 4 * height))
palette = sheet.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
frames = [rgb_frame(path).quantize(palette=palette, dither=Image.Dither.NONE) for path in paths]

output = Path("assets/avatar.gif")
output.parent.mkdir(exist_ok=True)
temporary = Path(".render/avatar.gif")
frames[0].save(temporary, save_all=True, append_images=frames[1:], loop=0, duration=120, optimize=True)
with Image.open(temporary) as animation:
    if animation.size != size or animation.n_frames != frame_count or animation.info.get("loop") != 0:
        raise ValueError("Invalid animated GIF")
temporary.replace(output)
print(f"Created {width} by {height} animated GIF ({output.stat().st_size:,} bytes).")

