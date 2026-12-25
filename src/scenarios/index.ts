import { frustration } from './frustration.js'
import { groups } from './groups.js'
import { session } from './session.js'
import { attachments } from './attachments.js'
import { hangs } from './hangs.js'
import { performance } from './performance.js'
import { timing } from './timing.js'
import { endpoint } from './endpoint.js'
import { server } from './server.js'
import { api } from './api.js'
import { wire } from './wire.js'
import { delivery } from './delivery.js'
import { identity } from './identity.js'
import { opt } from './opt.js'
import { ttl } from './ttl.js'
import { errors } from './errors.js'
import { platform } from './platform.js'

export const scenarios = [
  ...api, ...wire, ...endpoint, ...delivery, ...identity, ...session, ...groups, ...opt, ...ttl, ...errors, ...platform, ...server, ...timing, ...performance, ...hangs, ...attachments, ...frustration,
]
