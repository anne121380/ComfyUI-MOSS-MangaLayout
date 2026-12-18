"""Independent inset geometry, shared by guides, previews and compositing."""
import math
import numpy as np
import torch
from PIL import Image, ImageDraw

HALO = 12
INK = 3
def options(raw):
    def px(key, default, maximum, minimum=0):
        return max(minimum,min(maximum,int((raw or {}).get(key,default))))
    return dict(halo=px('halo',HALO,48), ink=px('ink',INK,12,1),
                feather=px('feather',6,32), guard=px('guard',2,12))


def quad(points):
    q = np.asarray(points, dtype=np.float64)
    if q.shape != (4, 2) or not np.isfinite(q).all():
        raise ValueError('异形格需要四个有效顶点')
    def cross(a, b, c):
        u, v = b-a, c-a
        return u[0]*v[1]-u[1]*v[0]
    for i in range(4):
        a, b, c, d = np.roll(q, -i, axis=0)
        if abs(cross(a,b,c)) < 1e-6 or (cross(a,b,c)*cross(a,b,d) < 0 and cross(c,d,a)*cross(c,d,b) < 0):
            raise ValueError('异形格不能自交或退化')
    return q


def scaled(panel, sx, sy):
    q = quad(panel['points']) * (sx, sy)
    z = float(panel.get('z', 1))
    if not math.isfinite(z) or z <= 0:
        raise ValueError('异形格层级必须为正数')
    x, y = np.floor(q.min(axis=0)).astype(int).tolist()
    right, bottom = np.ceil(q.max(axis=0)).astype(int).tolist()
    return dict(points=q.tolist(), z=z, x=x, y=y, w=right-x, h=bottom-y)


def layers(panels):
    return sorted(enumerate(panels), key=lambda pair: pair[1].get('z', 1) if 'points' in pair[1] else 0)


def stroke(draw, points, color, width):
    radius=(width-1)//2
    draw.line(points + points[:1], fill=color, width=width, joint='curve')
    for x, y in points:
        draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill=color)


def paint_inset(draw, panel, fill, ink=None):
    opt=options(panel.get("_opts"))
    pts = [(round(x), round(y)) for x, y in panel['points']]
    stroke(draw, pts, 'white', opt['ink']+2*opt['halo'])
    draw.polygon(pts, fill=fill)
    if ink is not None:
        stroke(draw, pts, ink, opt['ink'])


def guide(panels, width, height, regions=False):
    image = Image.new('RGB' if regions else 'L', (width,height), 'white')
    draw = ImageDraw.Draw(image)
    palette = [(255,179,186),(255,223,143),(166,227,233),(181,234,184),(214,182,255)]
    for i,p in layers(panels):
        color = palette[i] if i < len(palette) else tuple(40+(i*k)%200 for k in (53,97,137))
        if 'points' in p:
            paint_inset(draw, p, color if regions else 'white', None if regions else 'black')
        else:
            x,y = round(p['x']),round(p['y'])
            r,b = round(p['x']+p['w']),round(p['y']+p['h'])
            if r>x and b>y:
                draw.rectangle((x,y,r-1,b-1),fill=color if regions else None,
                               outline=None if regions else 'black',width=options(p.get('_opts'))['ink'])
    tensor = torch.from_numpy(np.array(image,dtype=np.float32)/255)
    return tensor[None] if regions else tensor[None,:,:,None].expand(-1,-1,-1,3)


def distance(q, xs, ys):
    # Even-odd rule works for either winding and for concave insets.
    inside = np.zeros((len(ys),xs.size),dtype=bool)
    dist = np.full(inside.shape,np.inf,dtype=np.float32)
    for (x,y),(u,v) in zip(q,np.roll(q,-1,axis=0)):
        dx,dy = float(u-x),float(v-y)
        rx,ry = xs-float(x),ys-float(y)
        if dy:
            inside ^= ((ys>float(y)) != (ys>float(v))) & (rx < ry*(dx/dy))
        t = np.clip((rx*dx+ry*dy)/(dx*dx+dy*dy),0,1)
        np.minimum(dist,(rx-t*dx)**2+(ry-t*dy)**2,out=dist)
    return np.where(inside,1.,-1.)*np.sqrt(dist)


def _point_in_quad(q, x, y):
    inside = False
    for i in range(4):
        ax, ay = float(q[i][0]), float(q[i][1])
        bx, by = float(q[(i + 1) % 4][0]), float(q[(i + 1) % 4][1])
        if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
            inside = not inside
    return inside


def _point_segment_distance(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    if not denom:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def _segment_enters_open_rect(ax, ay, bx, by, left, top, right, bottom):
    """Whether any point of the segment lies strictly inside the rectangle."""
    t0, t1 = 0.0, 1.0
    for p, d, low, high in ((ax, bx - ax, left, right), (ay, by - ay, top, bottom)):
        if abs(d) < 1e-12:
            if not low < p < high:
                return False
            continue
        u, v = (low - p) / d, (high - p) / d
        if u > v:
            u, v = v, u
        t0, t1 = max(t0, u), min(t1, v)
        if t0 >= t1:
            return False
    return t0 < t1


def rect_inside_quad(x, y, w, h, points, tol=0.01):
    """Whether an axis-aligned text rectangle stays inside a simple quadrilateral.

    Checking only the four corners is enough for a convex inset, but not for a
    concave one: the notch can enter the rectangle while every corner stays
    inside. We therefore also reject any polygon edge that crosses the rectangle's
    open interior. Boundary contact within ``tol`` is allowed.
    """
    if not all(math.isfinite(v) for v in (x, y, w, h)) or w <= 0 or h <= 0:
        return False
    q = np.asarray(points, dtype=np.float64)
    if q.shape != (4, 2) or not np.isfinite(q).all():
        return False
    x1, y1 = x + w, y + h
    corners = ((x, y), (x1, y), (x, y1), (x1, y1))
    for px, py in corners:
        if _point_in_quad(q, px, py):
            continue
        nearest = min(_point_segment_distance(px, py, float(q[i][0]), float(q[i][1]),
                                               float(q[(i + 1) % 4][0]), float(q[(i + 1) % 4][1]))
                      for i in range(4))
        if nearest > tol:
            return False
    left, top, right, bottom = x + tol, y + tol, x1 - tol, y1 - tol
    if left < right and top < bottom:
        for i in range(4):
            ax, ay = float(q[i][0]), float(q[i][1])
            bx, by = float(q[(i + 1) % 4][0]), float(q[(i + 1) % 4][1])
            if _segment_enters_open_rect(ax, ay, bx, by, left, top, right, bottom):
                return False
    return True


def shape_alpha(mask, region, box):
    if 'points' not in region and not region.get('above'):
        return
    left,top,right,bottom = box
    h,w = mask.shape[1:3]
    opt=options(region.get('inset_options'))
    guard,feather=opt['guard'],opt['feather']
    radius=opt['halo']+opt['ink']//2
    def ramp(v):
        return np.clip(v/feather,0,1) if feather else v>0
    sx,sy = region['page_w']/w,region['page_h']/h
    own = quad(region['points']) if 'points' in region else None
    blockers = [quad(q) for q in region.get('above',[])]
    xs = (np.arange(left,right,dtype=np.float32)+.5)*sx
    # Tile in page coordinates so a resized reference preserves the same halo.
    for y in range(top,bottom,128):
        end = min(bottom,y+128)
        ys = (np.arange(y,end,dtype=np.float32)[:,None]+.5)*sy
        alpha = np.ones((len(ys),len(xs)),np.float32)
        if own is not None:
            alpha *= ramp(distance(own,xs,ys)-guard)
        for q in blockers:
            pad=radius+guard+feather
            if q[:,1].max()+pad < ys.min() or q[:,1].min()-pad > ys.max():
                continue
            alpha *= ramp(-distance(q,xs,ys)-radius-guard)
        alpha = alpha*alpha*(3-2*alpha)
        mask[:,y:end,left:right] *= torch.as_tensor(alpha,device=mask.device,dtype=mask.dtype)
