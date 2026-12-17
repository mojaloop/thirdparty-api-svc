#!./node_modules/.bin/ts-node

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

 - Paweł Marzec <pawel.marzec@modusbox.com>
 - Lewis Daly <lewisd@crosslaketech.com>
 --------------
 ******/

import 'module-alias/register'

import { Server } from '@hapi/hapi'
import { Util } from '@mojaloop/central-services-shared'
import Config from './shared/config'
import ServiceServer from './server'
import { Command } from 'commander'

// how long Hapi waits for in-flight requests before it closes their connections
export const SERVER_STOP_TIMEOUT_MS = 5000

let apiServer: Server | undefined

// setup & start @hapi server
export async function startApiServer(): Promise<void> {
  apiServer = await ServiceServer.run(Config)
}

// stop what startApiServer opened: the server first, then the caches. Every step runs even if an
// earlier one fails, and the failures are thrown together. Safe to call more than once.
export async function stopApiServer(): Promise<void> {
  const server = apiServer
  apiServer = undefined
  const steps = [
    async () => server?.stop({ timeout: SERVER_STOP_TIMEOUT_MS }),
    // participant endpoint cache, initialised in server/start.ts
    () => Util.Endpoints.stopCache(),
    // participant cache, initialised by the FSPIOPHeaderValidation plugin for its proxies option
    () => Util.Participants.stopCache()
  ]
  const failures: unknown[] = []
  for (const step of steps) {
    try {
      await step()
    } catch (err) {
      failures.push(err)
    }
  }
  if (failures.length) throw new AggregateError(failures, 'stop failed')
}

// Util.startingProcess owns the process exit: SIGINT/SIGTERM, uncaught errors and a failed start
// all run stopApiServer and exit once the logger has flushed
const startServices = () => Util.startingProcess(startApiServer, stopApiServer)

// handle script parameters
const program = new Command(Config.PACKAGE.name)
program
  .version(Config.PACKAGE.version)
  .description('thirdparty-api-svc cli')
  .option('-p, --port <number>', 'listen on port', Config.PORT.toString())
  .option('-H, --host <string>', 'listen on host', Config.HOST)

// overload Config with script parameters
const options = program.opts()
Config.PORT = options.port
Config.HOST = options.host

// Start the API Server only
program.command('api').description('start the api server only').action(startServices)

program.command('all').description('start all services').action(startServices)

program.parse(process.argv)
