from body import Athlete
SHAPES = {
    # Two invented faces. No target follows a real person.
    "A": dict(lefty=True, muscle=.74, height=.32, extra=dict(targets={
        "head/head-rectangular": .2, "head/head-square": .22, "chin/chin-width-incr": .3, "chin/chin-prominent-incr": .3, "chin/chin-cleft-incr": .25, "nose/nose-hump-incr": .2, "nose/nose-width2-incr": .2,
        "nose/nose-point-width-incr": .35, "nose/nose-flaring-incr": .2, "cheek/{s}-cheek-bones-incr": .55, "cheek/{s}-cheek-volume-decr": .15, "eyebrows/eyebrows-trans-down": .45, "eyebrows/eyebrows-trans-forward": .2,
        "mouth/mouth-lowerlip-volume-incr": .35, "mouth/mouth-upperlip-volume-incr": .3, "mouth/mouth-scale-horiz-incr": .2, "eyes/{s}-eye-eyefold-down": .35, "eyes/{s}-eye-corner1-up": .15,
        "neck/neck-scale-horiz-incr": .35, "armslegs/{s}-upperarm-muscle-incr": .55, "armslegs/{s}-lowerarm-muscle-incr": .4, "armslegs/{s}-lowerleg-muscle-incr": .4, "armslegs/{s}-upperleg-muscle-incr": .3})),
    "B": dict(lefty=False, muscle=.55, height=.36, extra=dict(lean=.12, targets={
        "head/head-oval": .25, "head/head-rectangular": .3, "chin/chin-width-incr": .2, "nose/nose-width3-incr": .3, "nose/nose-scale-vert-incr": .3, "nose/nose-point-width-incr": .4, "nose/nose-volume-incr": .2,
        "forehead/forehead-scale-vert-incr": .2, "eyebrows/eyebrows-angle-down": .3, "eyebrows/eyebrows-trans-down": .25, "mouth/mouth-scale-horiz-incr": .25, "chin/chin-height-incr": .25, "eyes/{s}-eye-eyefold-down": .25, "armslegs/{s}-lowerarm-muscle-incr": .3, "armslegs/{s}-lowerleg-muscle-incr": .3})),
}
def make(who, data): return Athlete(data, **SHAPES[who])
