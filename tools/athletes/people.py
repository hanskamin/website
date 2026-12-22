from body import Athlete
SHAPES = {
    # Two invented faces. No target follows a real person.
    "A": dict(lefty=True, muscle=.74, height=.32, extra=dict(targets={
        "head/head-rectangular": .35, "chin/chin-width-incr": .35, "chin/chin-prominent-incr": .3, "nose/nose-hump-incr": .25, "nose/nose-scale-vert-incr": .2,
        "cheek/{s}-cheek-bones-incr": .5, "cheek/{s}-cheek-volume-decr": .3, "eyebrows/eyebrows-trans-down": .3, "mouth/mouth-lowerlip-volume-incr": .25,
        "neck/neck-scale-horiz-incr": .35, "armslegs/{s}-upperarm-muscle-incr": .55, "armslegs/{s}-lowerarm-muscle-incr": .4, "armslegs/{s}-lowerleg-muscle-incr": .4, "armslegs/{s}-upperleg-muscle-incr": .3})),
    "B": dict(lefty=False, muscle=.55, height=.36, extra=dict(lean=.12, targets={
        "head/head-oval": .5, "chin/chin-triangle": .3, "nose/nose-width3-incr": .3, "nose/nose-point-up": .2, "forehead/forehead-scale-vert-incr": .3,
        "eyebrows/eyebrows-angle-down": .3, "mouth/mouth-scale-horiz-incr": .3, "chin/chin-height-incr": .25, "armslegs/{s}-lowerarm-muscle-incr": .3, "armslegs/{s}-lowerleg-muscle-incr": .3})),
}
def make(who, data): return Athlete(data, **SHAPES[who])
