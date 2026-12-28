  // ------------------------------------------------------------------ defaults
  //
  // What a value is taken to be when a scene's file does not say it: one table, kept here once.
  // The app reads the same table (WallpaperEngineDefaults.swift), so what its editor shows of a
  // value left unsaid is what the player plays. The table is plain JSON, up to the last `;` of
  // this file, so that both can read it.
  //
  // object: what every object takes; text, sound, light: what objects of those kinds take.
  // general: the scene's own values. lit: what a lit picture's material takes, and the ambient
  // light it is lit with (0.2, where a model's is 0: both as the player has had them; which of
  // them Wallpaper Engine takes is open, docs/we-format.md). material: a model's material.
  // particles: by part of a system — its emitters, what sets a new particle up (initializers, by
  // name, and what all of them take), what changes one as it lives (operators, likewise),
  // remapping, collisions, and the system's own values.
  var defaults = {
    "object": {
      "scale": 1,
      "angles": 0,
      "alpha": 1,
      "color": 1,
      "visible": true,
      "parallaxDepth": 1,
      "brightness": 1,
      "colorBlendMode": 0,
      "alignment": "center",
      "solid": true,
      "disablepropagation": false,
      "copybackground": true,
      "clampuvs": false,
      "queuemode": "sequential"
    },
    "text": {
      "text": "",
      "pointsize": 32,
      "horizontalalign": "center",
      "verticalalign": "center",
      "padding": 0,
      "opaquebackground": false,
      "backgroundcolor": 0,
      "limitwidth": false,
      "maxwidth": 0,
      "limitrows": false,
      "maxrows": 1,
      "limituseellipsis": false,
      "spacing": 0,
      "outline": false,
      "outlinecolor": 0,
      "outlinethickness": 1,
      "dropshadow": false,
      "dropshadowcolor": 0,
      "dropshadowoffset": 0,
      "dropshadowsize": 0,
      "dropshadowopacity": 1,
      "blur": false,
      "blursize": 0
    },
    "sound": {
      "startsilent": false,
      "mintime": 0,
      "maxtime": 0,
      "volume": 1,
      "playbackmode": "loop"
    },
    "light": {
      "light": "lpoint",
      "intensity": 1,
      "radius": 0,
      "exponent": 1
    },
    "general": {
      "ambientcolor": 0,
      "bloom": false,
      "bloomhdrfeather": 0.1,
      "bloomhdriterations": 8,
      "bloomhdrscatter": 1.619,
      "bloomhdrstrength": 2,
      "bloomhdrthreshold": 1,
      "bloomstrength": 2,
      "bloomthreshold": 0.65,
      "bloomtint": 1,
      "camerafade": true,
      "cameraparallax": false,
      "cameraparallaxamount": 0.5,
      "cameraparallaxdelay": 0.1,
      "cameraparallaxmouseinfluence": 0.5,
      "camerashake": false,
      "camerashakeamplitude": 0.5,
      "camerashakeroughness": 1,
      "camerashakespeed": 3,
      "clearcolor": 0,
      "farz": 10000,
      "fov": 50,
      "gravitystrength": 1,
      "hdr": false,
      "nearz": 0.01,
      "skylightcolor": 0,
      "winddirection": 0,
      "windenabled": false,
      "windstrength": 1,
      "zoom": 1
    },
    "lit": {
      "ambientcolor": 0.2,
      "metallic": 0.5,
      "roughness": 0.5,
      "reflectivity": 1
    },
    "material": {
      "metallic": 0,
      "roughness": 0.5
    },
    "particles": {
      "initializer": {
        "exponent": 1
      },
      "initializers": {
        "lifetimerandom": {
          "min": 0,
          "max": 1
        },
        "sizerandom": {
          "min": 5,
          "max": 50
        },
        "alpharandom": {
          "min": 0.05,
          "max": 1
        },
        "velocityrandom": {
          "min": [
            -32,
            -32,
            0
          ],
          "max": [
            32,
            32,
            0
          ]
        },
        "rotationrandom": {
          "min": 0,
          "max": [
            0,
            0,
            6.283185307179586
          ]
        },
        "angularvelocityrandom": {
          "min": [
            0,
            0,
            -5
          ],
          "max": [
            0,
            0,
            5
          ]
        },
        "turbulentvelocityrandom": {
          "forward": [
            0,
            1,
            0
          ],
          "offset": 0,
          "scale": 1,
          "speedmin": 100,
          "speedmax": 250,
          "timescale": 1,
          "phasemin": 0,
          "phasemax": 0.1,
          "right": [
            1,
            0,
            0
          ]
        },
        "mapsequencearoundcontrolpoint": {
          "count": 32,
          "speedmin": 0,
          "speedmax": 0,
          "axis": [
            0,
            0,
            1
          ],
          "controlpoint": 0,
          "bounds": [
            0,
            1
          ]
        },
        "hsvcolorrandom": {
          "huemin": 0,
          "huemax": 1,
          "saturationmin": 0,
          "saturationmax": 1,
          "valuemin": 0,
          "valuemax": 1,
          "huesteps": 6
        },
        "mapsequencebetweencontrolpoints": {
          "count": 32,
          "controlpointstart": 0,
          "controlpointend": 1,
          "flags": 0,
          "arcamount": 0.25,
          "arcdirection": [
            0,
            1,
            0
          ],
          "sizereductionamount": 0.9
        },
        "positionoffsetrandom": {
          "distance": 100,
          "scale": 0.001,
          "timescale": 1,
          "octaves": 6
        },
        "inheritcontrolpointvelocity": {
          "controlpoint": 0,
          "min": 1,
          "max": 1
        },
        "colorrandom": {
          "min": 0,
          "max": 255
        }
      },
      "remapping": {
        "inputrangemin": 0,
        "inputrangemax": 1,
        "outputrangemin": 0,
        "outputrangemax": 1,
        "inputcontrolpoint0": 0,
        "inputcontrolpoint1": 1,
        "transforminputscale": 2,
        "transformoctaves": 4,
        "flags": 1
      },
      "operator": {
        "starttime": 0,
        "endtime": 1,
        "frequencymin": 0,
        "frequencymax": 10,
        "phasemin": 0,
        "phasemax": 6.283185307179586,
        "blendinstart": 0,
        "blendinend": 0,
        "blendoutstart": 1,
        "blendoutend": 1
      },
      "operators": {
        "movement": {
          "gravity": 0,
          "drag": 0
        },
        "angularmovement": {
          "force": 0,
          "drag": 0
        },
        "alphafade": {
          "fadeintime": 0.5,
          "fadeouttime": 0.5
        },
        "sizechange": {
          "startvalue": 1,
          "endvalue": 0
        },
        "alphachange": {
          "startvalue": 1,
          "endvalue": 0
        },
        "colorchange": {
          "startvalue": 1,
          "endvalue": 0
        },
        "oscillatealpha": {
          "scalemin": 0,
          "scalemax": 1
        },
        "oscillatesize": {
          "scalemin": 0.8,
          "scalemax": 1.2
        },
        "oscillateposition": {
          "mask": [
            1,
            1,
            0
          ],
          "scalemin": 0,
          "scalemax": 10,
          "frequencymax": 5
        },
        "turbulence": {
          "scale": 0.01,
          "timescale": 20,
          "phasemax": 0,
          "speedmin": 500,
          "speedmax": 1000,
          "mask": [
            1,
            1,
            0
          ]
        },
        "controlpointattract": {
          "controlpoint": 0,
          "scale": 512,
          "threshold": 512,
          "origin": 0
        },
        "vortex": {
          "controlpoint": 0,
          "offset": 0,
          "distanceinner": 500,
          "distanceouter": 650,
          "speedinner": 2500,
          "speedouter": 0,
          "axis": [
            0,
            0,
            1
          ]
        },
        "capvelocity": {
          "maxspeed": 100
        },
        "reducemovementnearcontrolpoint": {
          "controlpoint": 0,
          "distanceinner": 100,
          "distanceouter": 350,
          "reductioninner": 100,
          "reductionouter": 0
        },
        "maintaindistancetocontrolpoint": {
          "controlpoint": 0,
          "distance": 200,
          "variablestrength": 0
        },
        "maintaindistancebetweencontrolpoints": {
          "controlpointstart": 0,
          "controlpointend": 1
        },
        "boids": {
          "neighborthreshold": 50,
          "cohesionfactor": 1,
          "separationfactor": 1,
          "alignmentfactor": 0
        }
      },
      "collision": {
        "origin": 0,
        "distance": 0,
        "size": 100,
        "radius": 100,
        "bouncefactor": 0.5,
        "bouncefactorslide": 0
      },
      "emitter": {
        "controlpoint": 0,
        "origin": 0,
        "directions": 1,
        "distancemin": 0,
        "distancemax": 256,
        "sign": 0,
        "rate": 5,
        "instantaneous": 0,
        "speedmin": 0,
        "speedmax": 0,
        "duration": 0,
        "delay": 0,
        "flags": 0,
        "minperiodicdelay": 1,
        "maxperiodicdelay": 2,
        "minperiodicduration": 1,
        "maxperiodicduration": 2,
        "maxtoemitperperiod": 0
      },
      "system": {
        "maxcount": 100,
        "flags": 0,
        "sequencemultiplier": 1,
        "starttime": 0
      }
    }
  };
