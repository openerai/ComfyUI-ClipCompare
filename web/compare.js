import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const compareNodes = new Set(["ClipCompareImage", "ClipCompareVideo"]);
const videoExtensions = [".mkv", ".mp4", ".mov", ".m4v", ".webm", ".avi"];

function isVideoFile(file) {
    const name = file.name.toLowerCase();
    return videoExtensions.some((extension) => name.endsWith(extension));
}

function reportUploadError(detail) {
    console.error("[Clip Compare]", detail);
    app.extensionManager?.toast?.add({ severity: "error", summary: "Clip Compare", detail, life: 8000 });
}

function addVideoUpload(node) {
    const files = node.widgets?.find((widget) => widget.name === "file");
    if (!files) return;
    const idleLabel = "Choose video (MKV, MP4, …)";
    let uploading = false;

    async function upload(file) {
        if (uploading) return;
        uploading = true;
        button.label = "Uploading…";
        node.setDirtyCanvas(true, true);
        try {
            const body = new FormData();
            body.append("image", file);
            const response = await api.fetchApi("/upload/image", { method: "POST", body });
            if (response.status === 413) {
                throw new Error("The file exceeds the ComfyUI upload limit. Copy it into the input folder and refresh the node list, or raise --max-upload-size.");
            }
            if (!response.ok) throw new Error(`Upload failed (${response.status} ${response.statusText}).`);
            const { name, subfolder } = await response.json();
            const path = subfolder ? `${subfolder}/${name}` : name;
            if (!files.options.values.includes(path)) files.options.values = [...files.options.values, path];
            files.value = path;
            files.callback?.(path);
        } catch (error) {
            reportUploadError(error.message);
        } finally {
            uploading = false;
            button.label = idleLabel;
            node.setDirtyCanvas(true, true);
        }
    }

    const button = node.addWidget("button", "clip_compare_upload", null, () => {
        const picker = document.createElement("input");
        picker.type = "file";
        // Extensions are listed because some systems have no MIME type for MKV.
        picker.accept = videoExtensions.join(",");
        picker.addEventListener("change", () => {
            if (picker.files[0]) upload(picker.files[0]);
        });
        picker.click();
    }, { serialize: false });
    button.label = idleLabel;
    button.serialize = false;

    node.onDragOver = (event) => Boolean(event.dataTransfer?.types?.includes("Files"));
    node.onDragDrop = (event) => {
        const file = [...(event.dataTransfer?.files ?? [])].find(isVideoFile);
        if (!file) return false;
        upload(file);
        return true;
    };
}

function createViewer(node, isVideo) {
    const root = document.createElement("div");
    root.className = "clip-compare";
    const tools = document.createElement("div");
    const transport = document.createElement("div");
    const stage = document.createElement("div");
    const canvas = document.createElement("canvas");
    const status = document.createElement("div");
    status.setAttribute("role", "status");
    stage.append(canvas);
    root.append(tools, stage, transport, status);
    const context = canvas.getContext("2d");
    let sources = [];
    let animation = 0;
    let generation = 0;
    let frames = [[], []];
    let zoom = null;
    let fitScale = 1;
    let viewAnimation = 0;
    let pan = [0, 0];
    let drag;

    function control(parent, tag, label, handler) {
        const element = document.createElement(tag);
        element.setAttribute("aria-label", label);
        if (tag === "button") {
            element.type = "button";
            element.textContent = label;
            element.addEventListener("click", handler);
        } else {
            element.addEventListener("input", handler);
        }
        parent.append(element);
        return element;
    }

    function range(parent, label, min, max, step, value, handler) {
        const input = control(parent, "input", label, handler);
        Object.assign(input, { type: "range", min, max, step, value });
        input.title = label;
        return input;
    }

    const mode = control(tools, "select", "Compare mode", draw);
    for (const label of ["Wipe", "Side by side", "Difference"]) mode.add(new Option(label));
    const split = range(tools, "Wipe position", 0, 100, 1, 50, draw);
    const gain = range(tools, "Difference gain (1–16×)", 1, 16, 1, 1, draw);
    const pixels = control(tools, "button", "Pixels", () => {
        pixels.setAttribute("aria-pressed", String(pixels.getAttribute("aria-pressed") !== "true"));
        draw();
    });
    pixels.setAttribute("aria-pressed", "false");
    control(tools, "button", "Fit", () => {
        zoom = null;
        pan = [0, 0];
        cancelAnimationFrame(viewAnimation);
        viewAnimation = 0;
        draw();
    });
    control(tools, "button", "100% (1:1)", () => {
        zoom = 1;
        pan = [0, 0];
        pixels.setAttribute("aria-pressed", "true");
        draw();
        watchViewport();
    });
    control(tools, "button", "Fullscreen", async () => {
        try {
            if (document.fullscreenElement === root) await document.exitFullscreen();
            else await root.requestFullscreen();
        } catch {
            status.textContent = "Fullscreen is unavailable in this window.";
        }
    });

    let play, timeline, counter, batch;
    if (isVideo) {
        play = control(transport, "button", "Play", togglePlayback);
        control(transport, "button", "−1 frame", () => stepFrame(-1));
        control(transport, "button", "+1 frame", () => stepFrame(1));
        timeline = range(transport, "Playback position", 0, 0, 0.001, 0, () => {
            pause();
            seek(Number(timeline.value));
        });
        counter = document.createElement("output");
        transport.append(counter);
    } else {
        batch = control(transport, "select", "Image pair", () => loadPair(batch.selectedIndex));
    }

    function dimensions(media) {
        return isVideo ? [media.videoWidth, media.videoHeight] : [media.naturalWidth, media.naturalHeight];
    }

    function viewportSize() {
        const { width, height } = canvas.getBoundingClientRect();
        return [Math.round(width * devicePixelRatio), Math.round(height * devicePixelRatio)];
    }

    function watchViewport() {
        if (viewAnimation || zoom === null) return;
        viewAnimation = requestAnimationFrame(() => {
            viewAnimation = 0;
            const [width, height] = viewportSize();
            if (width && height && (canvas.width !== width || canvas.height !== height)) draw();
            watchViewport();
        });
    }

    function draw() {
        split.hidden = mode.value !== "Wipe";
        gain.hidden = mode.value !== "Difference";
        const [width, height] = viewportSize();
        if (!width || !height) return;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        context.fillStyle = "#111417";
        context.fillRect(0, 0, width, height);
        if (!sources.every(ready) || sources.length !== 2) return;

        const sideBySide = mode.value === "Side by side";
        const pane = sideBySide ? width / 2 : width;
        const reference = sources.map(dimensions).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0];
        fitScale = Math.min(pane / reference[0], height / reference[1]);
        const scale = zoom ?? fitScale;
        const referenceWidth = reference[0] * scale;
        const referenceHeight = reference[1] * scale;
        context.imageSmoothingEnabled = pixels.getAttribute("aria-pressed") !== "true";

        function paint(index, left, clipLeft, clipWidth, blend = "source-over") {
            const [sourceWidth, sourceHeight] = dimensions(sources[index]);
            const fit = Math.min(referenceWidth / sourceWidth, referenceHeight / sourceHeight);
            const w = sourceWidth * fit;
            const h = sourceHeight * fit;
            context.save();
            context.beginPath();
            context.rect(clipLeft, 0, clipWidth, height);
            context.clip();
            context.globalCompositeOperation = blend;
            const x = left + (pane - w) / 2 + pan[0] * pane;
            const y = (height - h) / 2 + pan[1] * height;
            context.drawImage(sources[index], Math.round(x), Math.round(y), w, h);
            context.restore();
        }

        const boundary = width * Number(split.value) / 100;
        if (sideBySide) {
            paint(0, 0, 0, pane);
            paint(1, pane, pane, pane);
        } else if (mode.value === "Difference") {
            context.fillStyle = "black";
            context.fillRect(0, 0, width, height);
            paint(0, 0, 0, width);
            paint(1, 0, 0, width, "difference");
        } else {
            paint(0, 0, 0, boundary);
            paint(1, 0, boundary, width - boundary);
            context.fillStyle = "#fff";
            context.fillRect(boundary - devicePixelRatio, 0, 2 * devicePixelRatio, height);
        }
        canvas.style.filter = mode.value === "Difference" ? `brightness(${gain.value})` : "";
    }

    function ready(media) {
        return isVideo ? media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA : media.complete && media.naturalWidth > 0;
    }

    function mediaUrl(file) {
        const { filename, subfolder, type } = file;
        return api.apiURL(`/view?${new URLSearchParams({ filename, subfolder, type })}`);
    }

    function resetMedia() {
        cancelAnimationFrame(animation);
        for (const media of sources) {
            if (!isVideo) continue;
            media.pause();
            media.removeAttribute("src");
            media.load();
        }
        sources = [];
        if (isVideo) {
            play.textContent = "Play";
            timeline.max = timeline.value = 0;
            counter.textContent = "";
        }
    }

    function loadPair(index) {
        const revision = ++generation;
        resetMedia();
        status.textContent = "Loading previews…";
        sources = frames.map((files) => {
            const file = files[files.length === 1 ? 0 : index];
            const media = document.createElement(isVideo ? "video" : "img");
            if (isVideo) Object.assign(media, { muted: true, playsInline: true, preload: "auto" });
            const loaded = () => {
                if (generation !== revision) return;
                if (sources.length === 2 && sources.every(ready)) {
                    status.textContent = sources.map((source, i) =>
                        `${i ? "After" : "Before"} ${dimensions(source).join(" × ")}`).join("  ·  ");
                    if (isVideo) {
                        timeline.max = duration();
                        if (!frames[0][0]?.fps) status.textContent += " · Frame rate unavailable";
                        updateTime();
                    }
                }
                draw();
            };
            media.addEventListener(isVideo ? "loadeddata" : "load", loaded);
            if (isVideo) media.addEventListener("seeked", draw);
            media.addEventListener("error", () => {
                if (generation === revision) status.textContent = "Preview could not load. Run the workflow again and check the input format.";
            });
            media.src = mediaUrl(file);
            return media;
        });
        draw();
    }

    function duration() {
        return Math.min(...sources.map((media) => media.duration));
    }

    function updateTime() {
        const time = sources[0].currentTime;
        timeline.value = time;
        counter.textContent = `${time.toFixed(2)} / ${duration().toFixed(2)} s`;
    }

    function seek(time) {
        if (sources.length !== 2 || !Number.isFinite(duration())) return;
        const target = Math.max(0, Math.min(duration(), time));
        for (const media of sources) media.currentTime = target;
        updateTime();
    }

    function pause() {
        cancelAnimationFrame(animation);
        for (const media of sources) media.pause();
        play.textContent = "Play";
    }

    function stepFrame(direction) {
        const fps = frames[0][0]?.fps;
        if (!fps || sources.length !== 2) return;
        pause();
        const frame = Math.floor(sources[0].currentTime * fps + 0.0001);
        seek((frame + direction + 0.1) / fps);
    }

    async function togglePlayback() {
        if (sources.length !== 2 || !sources.every(ready)) return;
        if (play.textContent === "Pause") {
            pause();
            return;
        }
        const pair = sources;
        seek(pair[0].currentTime >= duration() - 0.01 ? 0 : pair[0].currentTime);
        play.textContent = "Pause";
        try {
            await Promise.all(pair.map((media) => media.play()));
        } catch {
            if (sources === pair && play.textContent === "Pause") {
                pause();
                status.textContent = "Playback could not start.";
            }
            return;
        }
        function tick() {
            if (sources !== pair || play.textContent !== "Pause") return;
            const [master, follower] = pair;
            if (master.ended || follower.ended || master.currentTime >= duration()) {
                pause();
                seek(duration());
                return;
            }
            const tolerance = Math.max(0.02, 1 / (frames[0][0].fps || 30));
            if (!master.seeking && !follower.seeking && Math.abs(master.currentTime - follower.currentTime) > tolerance) {
                follower.currentTime = master.currentTime;
            }
            updateTime();
            draw();
            animation = requestAnimationFrame(tick);
        }
        tick();
    }

    stage.addEventListener("wheel", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const min = Math.min(1, fitScale);
        const max = Math.max(16, fitScale);
        zoom = Math.max(min, Math.min(max, (zoom ?? fitScale) * Math.exp(-event.deltaY * 0.0015)));
        draw();
        watchViewport();
    }, { passive: false });
    stage.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || drag) return;
        const rect = stage.getBoundingClientRect();
        const wipe = mode.value === "Wipe" && Math.abs(event.clientX - rect.left - rect.width * split.value / 100) < 16;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, wipe };
        stage.setPointerCapture(event.pointerId);
        event.stopPropagation();
    });
    stage.addEventListener("pointermove", (event) => {
        if (drag?.id !== event.pointerId) return;
        const rect = stage.getBoundingClientRect();
        if (drag.wipe) split.value = (event.clientX - rect.left) / rect.width * 100;
        else if (zoom !== null && zoom > fitScale) {
            const pane = mode.value === "Side by side" ? rect.width / 2 : rect.width;
            const limit = (zoom / fitScale + 1) / 2;
            pan[0] = Math.max(-limit, Math.min(limit, pan[0] + (event.clientX - drag.x) / pane));
            pan[1] = Math.max(-limit, Math.min(limit, pan[1] + (event.clientY - drag.y) / rect.height));
        }
        Object.assign(drag, { x: event.clientX, y: event.clientY });
        draw();
    });
    stage.addEventListener("lostpointercapture", () => { drag = null; });
    const observer = new ResizeObserver(draw);
    observer.observe(stage);

    status.textContent = "Connect Before and After, then run the workflow.";
    transport.hidden = true;
    node.addDOMWidget("clip_compare", "clip_compare", root, {
        serialize: false,
        getMinHeight: () => 275,
    });
    draw();

    return {
        update(output) {
            const before = output?.clip_compare_before;
            const after = output?.clip_compare_after;
            if (!before?.length || !after?.length) return;
            frames = [before, after];
            const count = Math.max(before.length, after.length);
            transport.hidden = !isVideo && count === 1;
            if (batch) {
                batch.replaceChildren();
                for (let i = 1; i <= count; i++) batch.add(new Option(`Pair ${i} / ${count}`));
            }
            loadPair(0);
        },
        dispose() {
            generation++;
            cancelAnimationFrame(viewAnimation);
            observer.disconnect();
            resetMedia();
        },
    };
}

app.registerExtension({
    name: "Opener.ClipCompare",
    setup() {
        const stylesheet = document.createElement("link");
        stylesheet.rel = "stylesheet";
        stylesheet.href = new URL("./compare.css", import.meta.url).href;
        document.head.append(stylesheet);
    },
    nodeCreated(node) {
        const className = node.comfyClass ?? node.constructor.comfyClass ?? node.type;
        if (className === "ClipCompareLoadVideo") {
            addVideoUpload(node);
            return;
        }
        if (!compareNodes.has(className)) return;
        if (typeof node.addDOMWidget !== "function") {
            console.warn("[Clip Compare] This ComfyUI frontend does not provide addDOMWidget. Update ComfyUI and reload.");
            return;
        }
        const viewer = createViewer(node, className === "ClipCompareVideo");
        const onExecuted = node.onExecuted;
        node.onExecuted = function (output) {
            onExecuted?.apply(this, arguments);
            viewer.update(output);
        };
        const onRemoved = node.onRemoved;
        node.onRemoved = function () {
            viewer.dispose();
            return onRemoved?.apply(this, arguments);
        };
        node.setSize([Math.max(node.size[0], 420), Math.max(node.size[1], 335)]);
    },
});
