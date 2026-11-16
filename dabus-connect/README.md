<p align="center">
  <a href="https://commercetools.com/">
    <img alt="commercetools logo" src="https://unpkg.com/@commercetools-frontend/assets/logos/commercetools_primary-logo_horizontal_RGB.png">
  </a></br>
  <b>Connect Application Starter in TypeScript</b>
</p>

This is the `starter-typescript` template to develop [connect applications](https://marketplace.commercetools.com/) in TypeScript.

## DaBus order integration: work in progress

The order mapper and DaBus OAuth/order client are implemented in `event/src/orders`.
They are not connected to the event handler or scheduled job. The starter
subscription and job still contain example behavior; **do not deploy this
connector yet**.

The current mapper requires an order number, customer email and name, calculated
tax totals, and SKUs. It rejects custom line items. Addresses use ISO alpha-3
country codes, as agreed for the DaBus contract. Only explicitly mapped fields
are exported; payment, discount, shipping, custom fields, and order status
mapping still require implementation and verification against DaBus.

The client uses OAuth client credentials, checks for an existing order before
creating it, and relies on the confirmed DaBus guarantee that an order number
cannot be created twice. HTTP failures are surfaced to the caller. Event
delivery, retries, reconciliation, configuration, and deployment wiring are
not yet implemented.

## Local DaBus API mock

With Node.js 24.18 or later, run `npm install` and then `npm run mock:dabus`
from this directory. The mock listens only on `http://127.0.0.1:4000` and
uses the server-variable defaults from `../site/swagger.yml`; for example,
`GET /v1/commercetools/test-b2b-project/orders`. Send a dummy bearer token
for operations requiring OAuth.

This is a Prism-generated mock, not DaBus: responses are synthetic, writes
are not persisted, and OAuth credentials are not verified. Stop it with
Ctrl+C. The production order client requires HTTPS and cannot use this HTTP
mock without separate test-only configuration.

## Instructions

Use `create-connect-app` cli with `starter-typescript` as `template` value to download this template repository to build the integration application , folder structure needs to be followed to ensure certification & deployment from commercetools connect team as stated [here](https://github.com/commercetools/connect-application-kit#readme) 

## Architecture principles for building an connect application 

* Connector solution should be lightweight in nature
* Connector solutions should follow test driven development. Unit , Integration (& E2E) tests should be included and successfully passed to be used
* No hardcoding of customer related config. If needed, values in an environment file which should not be maintained in repository
* Connector solution should be supported with detailed documentation
* Connectors should be point to point in nature, currently doesnt support any persistence capabilities apart from in memory persistence
* Connector solution should use open source technologies, although connector itself can be private for specific customer(s)
* Code should not contain console.log statements, use [the included logger](https://github.com/commercetools/merchant-center-application-kit/tree/main/packages-backend/loggers#readme) instead.
