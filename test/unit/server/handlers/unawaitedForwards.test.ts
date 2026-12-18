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
'use strict'

// Every handler below answers the HTTP request first and then forwards it without awaiting the
// forward. Util.startingProcess ends the process on an unhandled rejection, so a forward that fails
// (destination unreachable, and the error callback to the source unreachable too) must end in the
// handler's .catch: logged, the response unchanged, and no rejection left unhandled.
// Jest fails the running test on an unhandled rejection, and each test waits for the forward chain
// to settle before it ends, so a rejection that escapes fails the test that caused it.

import { Request, ResponseObject, ResponseToolkit } from '@hapi/hapi'
import Logger from '@mojaloop/central-services-logger'
import { Util } from '@mojaloop/central-services-shared'

import Config from '~/shared/config'
import AccountsId from '~/server/handlers/accounts/{ID}'
import AccountsIdError from '~/server/handlers/accounts/{ID}/error'
import ConsentRequests from '~/server/handlers/consentRequests'
import ConsentRequestsId from '~/server/handlers/consentRequests/{ID}'
import ConsentRequestsIdError from '~/server/handlers/consentRequests/{ID}/error'
import Consents from '~/server/handlers/consents'
import ConsentsId from '~/server/handlers/consents/{ID}'
import ConsentsIdError from '~/server/handlers/consents/{ID}/error'
import Services from '~/server/handlers/services/{ServiceType}'
import ServicesError from '~/server/handlers/services/{ServiceType}/error'
import * as Authorizations from '~/server/handlers/thirdpartyRequests/authorizations'
import * as Transactions from '~/server/handlers/thirdpartyRequests/transactions'
import * as Verifications from '~/server/handlers/thirdpartyRequests/verifications'
import { mockResponseToolkit } from 'test/unit/__mocks__/responseToolkit'

type Handler = (context: unknown, request: Request, h: ResponseToolkit) => Promise<ResponseObject>

const mockGetEndpointAndRender = jest.spyOn(Util.Endpoints, 'getEndpointAndRender')
const mockSendRequest = jest.spyOn(Util.Request, 'sendRequest')
const mockLoggerError = jest.spyOn(Logger, 'error')
jest.spyOn(Logger, 'info').mockReturnValue(Logger)

const request = {
  headers: {
    'fspiop-source': 'pispA',
    'fspiop-destination': 'dfspA'
  },
  params: {
    ID: 'b51ec534-ee48-4575-b6a9-ead2955b8069',
    ServiceType: 'THIRD_PARTY_DFSP'
  },
  payload: {}
}

const cases: Array<[string, Handler, number]> = [
  ['PUT /accounts/{ID}', AccountsId.put, 200],
  ['GET /accounts/{ID}', AccountsId.get, 202],
  ['PUT /accounts/{ID}/error', AccountsIdError.put, 200],
  ['POST /consentRequests', ConsentRequests.post, 202],
  ['PUT /consentRequests/{ID}', ConsentRequestsId.put, 202],
  ['PATCH /consentRequests/{ID}', ConsentRequestsId.patch, 202],
  ['PUT /consentRequests/{ID}/error', ConsentRequestsIdError.put, 200],
  ['POST /consents', Consents.post, 202],
  ['PUT /consents/{ID}', ConsentsId.put, 202],
  ['PATCH /consents/{ID}', ConsentsId.patch, 200],
  ['PUT /consents/{ID}/error', ConsentsIdError.put, 200],
  ['GET /services/{ServiceType}', Services.get, 202],
  ['PUT /services/{ServiceType}', Services.put, 200],
  ['PUT /services/{ServiceType}/error', ServicesError.put, 200],
  ['POST /thirdpartyRequests/authorizations', Authorizations.post, 202],
  ['PUT /thirdpartyRequests/authorizations/{ID}', Authorizations.put, 200],
  ['PUT /thirdpartyRequests/authorizations/{ID}/error', Authorizations.putError, 200],
  ['POST /thirdpartyRequests/transactions', Transactions.post, 202],
  ['GET /thirdpartyRequests/transactions/{ID}', Transactions.get, 202],
  ['PUT /thirdpartyRequests/transactions/{ID}', Transactions.put, 200],
  ['PATCH /thirdpartyRequests/transactions/{ID}', Transactions.patch, 202],
  ['PUT /thirdpartyRequests/transactions/{ID}/error', Transactions.putError, 200],
  ['POST /thirdpartyRequests/verifications', Verifications.post, 202],
  ['PUT /thirdpartyRequests/verifications/{ID}', Verifications.put, 200],
  ['PUT /thirdpartyRequests/verifications/{ID}/error', Verifications.putError, 200]
]

// the forward chain is a few awaits deep (forward, error callback, span); wait until the handler's
// .catch has logged, or give up after a bounded number of turns of the event loop
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setImmediate(resolve))
    const logged = mockLoggerError.mock.calls.some(
      ([message]) => typeof message === 'string' && message.includes('async handler threw an unhandled error')
    )
    if (logged) break
  }
  // one more turn so any rejection that is still unhandled is reported to this test
  await new Promise((resolve) => setImmediate(resolve))
}

describe('handlers that forward after answering', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockLoggerError.mockReturnValue(Logger)
    // the destination and the source's callback endpoint are both unreachable
    mockGetEndpointAndRender.mockRejectedValue(new Error('connect ECONNREFUSED'))
    mockSendRequest.mockRejectedValue(new Error('connect ECONNREFUSED'))
  })

  it.each(cases)('%s logs a failed forward and leaves no unhandled rejection', async (_name, handler, code) => {
    const response = await handler(null, request as unknown as Request, mockResponseToolkit)
    expect(response.statusCode).toBe(code)

    await settle()

    // the .catch ran to its end: its context line, then the error itself
    expect(mockLoggerError).toHaveBeenCalledWith(expect.stringContaining('async handler threw an unhandled error'))
    expect(mockLoggerError).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'FSPIOPError' }))
  })

  describe('with PARTICIPANT_LIST_LOCAL', () => {
    const participantListServiceUrl = Config.PARTICIPANT_LIST_SERVICE_URL

    beforeEach(() => {
      Config.PARTICIPANT_LIST_LOCAL = ['dfspa', 'dfspb']
      Config.PARTICIPANT_LIST_SERVICE_URL = undefined
    })

    afterEach(() => {
      Config.PARTICIPANT_LIST_LOCAL = undefined
      Config.PARTICIPANT_LIST_SERVICE_URL = participantListServiceUrl
    })

    it('GET /services/{ServiceType} logs a failed reply and leaves no unhandled rejection', async () => {
      const response = await Services.get(null, request as unknown as Request, mockResponseToolkit)
      expect(response.statusCode).toBe(202)

      await settle()

      expect(mockLoggerError).toHaveBeenCalledWith(
        'Services::put - forwardGetServicesServiceTypeRequestFromProviderService async handler threw an unhandled error'
      )
      expect(mockLoggerError).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'FSPIOPError' }))
    })
  })
})
