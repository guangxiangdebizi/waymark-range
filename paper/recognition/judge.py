"""Whether a first answer is right. The whole string, the gap within the tolerance, or every object in order; nothing in between."""
import math


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def right(kind, truth, answer, tolerance):
    if kind == 'text':
        return isinstance(answer, str) and answer.upper() == truth['text']
    if kind == 'gap':
        return _number(answer) and abs(answer - truth['x']) <= tolerance['gapPx']
    if kind == 'ordered':
        points = truth['points']
        return isinstance(answer, list) and len(answer) == len(points) and all(
            isinstance(at, list) and len(at) == 2 and all(map(_number, at)) and math.dist(at, wanted) <= tolerance['pointPx'] for at, wanted in zip(answer, points))
    raise ValueError(kind)
