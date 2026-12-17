/*****
 License
 --------------
 Copyright © 2020-2025 Mojaloop Foundation
 The Mojaloop files are made available by the Mojaloop Foundation under the Apache License, Version 2.0 (the "License") and you may not use these files except in compliance with the License. You may obtain a copy of the License at

 http://www.apache.org/licenses/LICENSE-2.0

 Unless required by applicable law or agreed to in writing, the Mojaloop files are distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the specific language governing permissions and limitations under the License.

 Contributors
 --------------
 This is the official list of the Mojaloop project contributors for this file.
 Names of the original copyright holders (individuals or organizations)
 should be listed with a '*' in the first column. People who have
 contributed from an organization can be listed under the organization
 that actually holds the copyright for their contributions (see the
 Mojaloop Foundation for an example). Those individuals should have
 their names indented and be marked with a '-'. Email address can be added
 optionally within square brackets <email>.

 * Mojaloop Foundation
 - Name Surname <name.surname@mojaloop.io>
 --------------
 ******/

import { Server } from '@hapi/hapi'
import { Util } from '@mojaloop/central-services-shared'
import Config from '~/shared/config'
import plugins from '~/server/plugins'

describe('server/plugins', (): void => {
  afterEach(async (): Promise<void> => {
    jest.restoreAllMocks()
    await Util.Participants.stopCache()
  })

  it('registers FSPIOPHeaderValidation with proxies from the service config', async (): Promise<void> => {
    const server = new Server()
    const register = jest.spyOn(server, 'register')
    const initializeParticipantsCache = jest.spyOn(Util.Participants, 'initializeCache')

    await plugins.register(server)

    expect(register).toHaveBeenCalledTimes(1)
    expect(register.mock.calls[0][0]).toContainEqual({
      plugin: Util.Hapi.FSPIOPHeaderValidation.plugin,
      options: {
        proxies: {
          switchUrl: Config.ENDPOINT_SERVICE_URL,
          hubName: Config.HUB_PARTICIPANT.NAME,
          cacheConfig: Config.ENDPOINT_CACHE_CONFIG
        }
      }
    })
    // the plugin sets up the participant cache it checks FSPIOP-Proxy callers against
    expect(initializeParticipantsCache).toHaveBeenCalledWith(
      Config.ENDPOINT_CACHE_CONFIG,
      expect.objectContaining({ hubName: Config.HUB_PARTICIPANT.NAME })
    )
  })
})
