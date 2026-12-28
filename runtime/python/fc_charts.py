"""Looks at a chart in the moment it is saved: labels that run into each other, bars that hide other bars, a legend that
lies over the data. A finished picture shows none of that to a model that cannot look at it."""

_said = {}


def _boxes(items, renderer):
    out = []
    for item in items:
        try:
            if item.get_visible() and (not hasattr(item, "get_text") or item.get_text().strip()):
                out.append(item.get_window_extent(renderer))
        except Exception:
            pass
    return out


def _crowded(ax, renderer):
    """Labels under the axis that touch the next one. Turned ones lie side by side although their frames overlap."""
    labels = [x for x in ax.get_xticklabels() if x.get_visible() and x.get_text().strip()]
    if len(labels) < 3 or any(x.get_rotation() % 180 for x in labels):
        return 0
    boxes = sorted(_boxes(labels, renderer), key=lambda b: b.x0)
    return sum(1 for a, b in zip(boxes, boxes[1:]) if b.x0 < a.x1 - 1)


def _bars(ax):
    from matplotlib.patches import Rectangle

    return [r for box in ax.containers for r in getattr(box, "patches", []) if isinstance(r, Rectangle) and r.get_width() and r.get_height()]


def _hidden(fig, renderer):
    """Bars of a second axis stand exactly before those of the first."""
    axes = fig.get_axes()
    for i, back in enumerate(axes):
        for front in axes[i + 1:]:
            if not (back.get_shared_x_axes().joined(back, front) and back.get_position().bounds == front.get_position().bounds):
                continue
            behind, before = (_boxes(_bars(a), renderer) for a in (back, front))
            lost = sum(1 for b in behind if any(f.x0 <= b.x0 + 1 and f.x1 >= b.x1 - 1 for f in before))
            if behind and lost >= max(2, len(behind) / 2):
                return True
    return False


def look(fig, name, key):
    # The same chart saved once more counts as it is now, not as it was before.
    _said.pop(key, None)
    fig.canvas.draw()
    renderer, found = fig.canvas.get_renderer(), []
    for ax in fig.get_axes():
        n = _crowded(ax, renderer)
        if n:
            found.append("the labels under the axis run into each other. Turn them with plt.xticks(rotation=45, ha='right'), or show fewer or shorter ones")
        legend = ax.get_legend()
        if legend and legend.get_visible():
            box = legend.get_window_extent(renderer)
            if any(min(box.x1, b.x1) - max(box.x0, b.x0) > 3 and min(box.y1, b.y1) - max(box.y0, b.y0) > 3 for a in fig.get_axes() for b in _boxes(_bars(a), renderer)):
                found.append("the legend lies over the bars. Put it beside the chart with ax.legend(loc='upper left', bbox_to_anchor=(1.01, 1))")
    if _hidden(fig, renderer):
        found.append("the bars of the second axis stand exactly before those of the first and hide them. Put them side by side (x - w/2 and x + w/2), or draw the second row of values as a line")
    if found:
        _said[key] = (f"The chart {name} is hard to read: " + "; ".join(dict.fromkeys(found)) + ". Then save it again and use savefig(..., bbox_inches='tight').")


def watch():
    """matplotlib is only touched when the script itself loads it."""
    import importlib.abc
    import importlib.util
    import sys

    class Finder(importlib.abc.MetaPathFinder):
        def find_spec(self, name, path, target=None):
            if name != "matplotlib.figure":
                return None
            sys.meta_path.remove(self)
            spec = importlib.util.find_spec(name)
            if spec and spec.loader:
                run = spec.loader.exec_module

                def exec_module(module):
                    run(module)
                    save = module.Figure.savefig

                    def savefig(self, fname, *rest, **more):
                        out = save(self, fname, *rest, **more)
                        try:
                            import os

                            named = isinstance(fname, (str, os.PathLike))
                            # A chart in memory counts by its place there, and every page of a PDF is a chart of its own.
                            key = os.path.abspath(str(fname)) if named else (fname, getattr(fname, "get_pagecount", int)())
                            look(self, os.path.basename(str(fname)) if named else "of this step", key)
                        except Exception:
                            pass
                        return out

                    module.Figure.savefig = savefig

                spec.loader.exec_module = exec_module
            return spec

    sys.meta_path.insert(0, Finder())


def report():
    return list(_said.values())[-3:]
