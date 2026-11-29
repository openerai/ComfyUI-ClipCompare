from pathlib import Path
from uuid import uuid4

import folder_paths
from nodes import PreviewImage

try:
    from comfy_api.latest import Types

    VIDEO_FORMAT = Types.VideoContainer.MP4
    VIDEO_CODEC = Types.VideoCodec.H264
except (ImportError, AttributeError):
    VIDEO_FORMAT = VIDEO_CODEC = None


class ClipCompareImage:
    CATEGORY = "compare"
    FUNCTION = "compare"
    RETURN_TYPES = ()
    OUTPUT_NODE = True
    DESCRIPTION = "Compare two images or image batches. A single image can be compared against every item in a batch."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"before": ("IMAGE",), "after": ("IMAGE",)}}

    def compare(self, before, after):
        batch_sizes = (len(before), len(after))
        if min(batch_sizes) == 0 or (min(batch_sizes) != 1 and len(before) != len(after)):
            raise ValueError("Connect equal-sized image batches or one image on either side.")

        previews = PreviewImage()
        return {"ui": {
            "clip_compare_before": previews.save_images(before, "clip_compare/before")["ui"]["images"],
            "clip_compare_after": previews.save_images(after, "clip_compare/after")["ui"]["images"],
        }}


class ClipCompareVideo:
    CATEGORY = "compare"
    FUNCTION = "compare"
    RETURN_TYPES = ()
    OUTPUT_NODE = True
    DESCRIPTION = "Compare two VIDEO outputs on one timeline using temporary MP4 previews."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"before": ("VIDEO",), "after": ("VIDEO",)}}

    def compare(self, before, after):
        directory = Path(folder_paths.get_temp_directory()) / "clip_compare"
        directory.mkdir(parents=True, exist_ok=True)
        created = []
        previews = {}
        try:
            for side, video in (("before", before), ("after", after)):
                path = directory / f"{side}_{uuid4().hex}.mp4"
                created.append(path)
                video.save_to(str(path), format=VIDEO_FORMAT, codec=VIDEO_CODEC)
                fps = self.preview_fps(path)
                previews[f"clip_compare_{side}"] = [{
                    "filename": path.name,
                    "subfolder": directory.name,
                    "type": "temp",
                    "fps": fps,
                }]
        except Exception:
            for path in created:
                path.unlink(missing_ok=True)
            raise

        return {"ui": previews}

    @staticmethod
    def preview_fps(path):
        # Read the exported stream so this also works with older VIDEO objects.
        import av

        with av.open(str(path)) as container:
            stream = container.streams.video[0]
            rate = stream.average_rate or stream.guessed_rate
            return float(rate) if rate else None


NODE_CLASS_MAPPINGS = {"ClipCompareImage": ClipCompareImage}
NODE_DISPLAY_NAME_MAPPINGS = {"ClipCompareImage": "Image Compare (Before / After)"}
if VIDEO_FORMAT is not None:
    NODE_CLASS_MAPPINGS["ClipCompareVideo"] = ClipCompareVideo
    NODE_DISPLAY_NAME_MAPPINGS["ClipCompareVideo"] = "Video Compare (Before / After)"
WEB_DIRECTORY = "./web"
