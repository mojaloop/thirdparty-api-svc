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

 * Paweł Marzec <pawel.marzec@modusbox.com>
 * Lewis Daly <lewisd@crosslaketech.com>
 --------------
 ******/
import { ServiceConfig } from '~/shared/config'

type StartStop = () => Promise<void>

const mockStartingProcess = jest.fn()
const mockStopCache = jest.fn()
const mockStopParticipantsCache = jest.fn()
jest.mock('@mojaloop/central-services-shared', () => {
  const actual = jest.requireActual('@mojaloop/central-services-shared')
  return {
    ...actual,
    Util: {
      ...actual.Util,
      startingProcess: (...args: unknown[]) => mockStartingProcess(...args),
      Endpoints: {
        ...actual.Util.Endpoints,
        stopCache: (...args: unknown[]) => mockStopCache(...args)
      },
      Participants: {
        ...actual.Util.Participants,
        stopCache: (...args: unknown[]) => mockStopParticipantsCache(...args)
      }
    }
  }
})
jest.mock('~/server')

interface CliUnderTest {
  cli: typeof import('~/cli')
  Config: ServiceConfig
  run: jest.Mock
  mockServer: { stop: jest.Mock }
}

// cli.ts parses process.argv when it is imported, so load a fresh copy for every command
async function loadCli(command: string): Promise<CliUnderTest> {
  process.argv = ['node', 'cli.ts', command]
  let loaded: CliUnderTest | undefined
  await jest.isolateModulesAsync(async () => {
    const server = (await import('~/server')).default
    const mockServer = { stop: jest.fn().mockResolvedValue(undefined) }
    const run = server.run as jest.Mock
    run.mockResolvedValue(mockServer)
    const Config = (await import('~/shared/config')).default as ServiceConfig
    const cli = await import('~/cli')
    loaded = { cli, Config, run, mockServer }
  })
  return loaded as CliUnderTest
}

describe('cli', (): void => {
  beforeEach((): void => {
    mockStartingProcess.mockReset().mockResolvedValue(undefined)
    mockStopCache.mockReset().mockResolvedValue(undefined)
    mockStopParticipantsCache.mockReset().mockResolvedValue(undefined)
  })

  it.each(['all', 'api'])('`%s` starts the api server through Util.startingProcess', async (command): Promise<void> => {
    const { cli, Config, run } = await loadCli(command)

    expect(mockStartingProcess).toHaveBeenCalledTimes(1)
    expect(mockStartingProcess).toHaveBeenCalledWith(cli.startApiServer, cli.stopApiServer)
    expect(run).not.toHaveBeenCalled()

    const [startFn] = mockStartingProcess.mock.calls[0] as [StartStop, StartStop]
    await startFn()

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        PACKAGE: Config.PACKAGE,
        PORT: Config.PORT,
        HOST: Config.HOST,
        ENDPOINT_CACHE_CONFIG: {
          expiresIn: 180000,
          generateTimeout: 30000
        },
        ENDPOINT_SERVICE_URL: 'http://central-ledger.local:3001'
      })
    )
  })

  it('stopApiServer stops the server, then the caches, and is safe to call again', async (): Promise<void> => {
    const { cli, mockServer } = await loadCli('all')
    const order: string[] = []
    mockServer.stop.mockImplementation(async () => {
      order.push('server')
    })
    mockStopCache.mockImplementation(async () => {
      order.push('endpoints cache')
    })
    mockStopParticipantsCache.mockImplementation(async () => {
      order.push('participants cache')
    })

    await cli.startApiServer()
    await cli.stopApiServer()

    expect(mockServer.stop).toHaveBeenCalledTimes(1)
    expect(mockServer.stop).toHaveBeenCalledWith({ timeout: cli.SERVER_STOP_TIMEOUT_MS })
    expect(order).toEqual(['server', 'endpoints cache', 'participants cache'])

    await cli.stopApiServer()

    expect(mockServer.stop).toHaveBeenCalledTimes(1)
    expect(mockStopCache).toHaveBeenCalledTimes(2)
    expect(mockStopParticipantsCache).toHaveBeenCalledTimes(2)
  })

  it('stopApiServer runs every step when one fails and throws the failures together', async (): Promise<void> => {
    const { cli, mockServer } = await loadCli('all')
    const serverError = new Error('server stop failed')
    const cacheError = new Error('endpoint cache stop failed')
    mockServer.stop.mockRejectedValueOnce(serverError)
    mockStopCache.mockRejectedValueOnce(cacheError)

    await cli.startApiServer()
    const result = cli.stopApiServer()

    await expect(result).rejects.toBeInstanceOf(AggregateError)
    await expect(result).rejects.toMatchObject({ message: 'stop failed', errors: [serverError, cacheError] })
    expect(mockServer.stop).toHaveBeenCalledTimes(1)
    expect(mockStopCache).toHaveBeenCalledTimes(1)
    expect(mockStopParticipantsCache).toHaveBeenCalledTimes(1)
  })

  it('stopApiServer after a failed start only stops the caches', async (): Promise<void> => {
    const { cli, run, mockServer } = await loadCli('all')
    run.mockRejectedValueOnce(new Error('listen EADDRINUSE'))

    await expect(cli.startApiServer()).rejects.toThrow('listen EADDRINUSE')
    await cli.stopApiServer()

    expect(mockServer.stop).not.toHaveBeenCalled()
    expect(mockStopCache).toHaveBeenCalledTimes(1)
    expect(mockStopParticipantsCache).toHaveBeenCalledTimes(1)
  })
})
