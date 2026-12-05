/**
 * Sample Postman collection v2.1 that exercises every generator feature:
 * auth chaining, response variable extraction, folders, negative tests and a
 * destructive request.
 */
export const demoCollection = {
  info: {
    _postman_id: 'b6f0d1d0-0000-4000-8000-demo00000001',
    name: 'Demo Users API',
    description: 'Sample collection for the API automation portal. Targets the built-in demo API.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [{ key: 'baseUrl', value: 'http://127.0.0.1:8080' }],
  item: [
    {
      name: 'Auth',
      item: [
        {
          name: 'Login',
          event: [
            {
              listen: 'test',
              script: {
                exec: [
                  'pm.test("Login returns an access token", function () {',
                  '  const json = pm.response.json();',
                  '  pm.expect(json.token).to.be.a("string");',
                  '  pm.expect(json.token.length).to.be.above(10);',
                  '  pm.collectionVariables.set("token", json.token);',
                  '});',
                  'pm.response.to.have.status(200);',
                ],
              },
            },
          ],
          request: {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: {
              mode: 'raw',
              raw: '{\n  "email": "demo@example.com",\n  "password": "demo1234"\n}',
              options: { raw: { language: 'json' } },
            },
            url: {
              raw: '{{baseUrl}}/demo-api/auth/login',
              host: ['{{baseUrl}}'],
              path: ['demo-api', 'auth', 'login'],
            },
          },
        },
      ],
    },
    {
      name: 'Users',
      item: [
        {
          name: 'List users',
          event: [
            {
              listen: 'test',
              script: {
                exec: [
                  'pm.test("Users list is returned", function () {',
                  '  const json = pm.response.json();',
                  '  pm.expect(json).to.be.an("array");',
                  '  pm.expect(json.length).to.be.above(0);',
                  '  pm.expect(json[0].id).to.exist;',
                  '  pm.collectionVariables.set("existingUserId", json[0].id);',
                  '});',
                  'pm.response.to.have.status(200);',
                ],
              },
            },
          ],
          request: {
            method: 'GET',
            header: [{ key: 'Accept', value: 'application/json' }],
            auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
            url: {
              raw: '{{baseUrl}}/demo-api/users',
              host: ['{{baseUrl}}'],
              path: ['demo-api', 'users'],
            },
          },
        },
        {
          name: 'Create user',
          event: [
            {
              listen: 'test',
              script: {
                exec: [
                  'const json = pm.response.json();',
                  'pm.test("User is created", function () {',
                  '  pm.expect(json.id).to.exist;',
                  '  pm.expect(json.name).to.eql("Ada Lovelace");',
                  '  pm.collectionVariables.set("createdUserId", json.id);',
                  '});',
                  'pm.response.to.have.status(201);',
                ],
              },
            },
          ],
          request: {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
            body: {
              mode: 'raw',
              raw: '{\n  "name": "Ada Lovelace",\n  "email": "ada+{{$randomInt}}@example.com",\n  "role": "qa"\n}',
              options: { raw: { language: 'json' } },
            },
            url: {
              raw: '{{baseUrl}}/demo-api/users',
              host: ['{{baseUrl}}'],
              path: ['demo-api', 'users'],
            },
          },
        },
        {
          name: 'Get created user',
          event: [
            {
              listen: 'test',
              script: {
                exec: [
                  'pm.test("Created user can be fetched", function () {',
                  '  const json = pm.response.json();',
                  '  pm.expect(json.id).to.exist;',
                  '  pm.expect(json.email).to.be.a("string");',
                  '});',
                  'pm.response.to.have.status(200);',
                ],
              },
            },
          ],
          request: {
            method: 'GET',
            header: [{ key: 'Accept', value: 'application/json' }],
            auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
            url: {
              raw: '{{baseUrl}}/demo-api/users/{{createdUserId}}',
              host: ['{{baseUrl}}'],
              path: ['demo-api', 'users', '{{createdUserId}}'],
            },
          },
        },
        {
          name: 'Delete created user',
          event: [
            {
              listen: 'test',
              script: {
                exec: [
                  'pm.test("User is deleted", function () {',
                  '  pm.expect(pm.response.code).to.eql(204);',
                  '});',
                  'pm.response.to.have.status(204);',
                ],
              },
            },
          ],
          request: {
            method: 'DELETE',
            auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
            url: {
              raw: '{{baseUrl}}/demo-api/users/{{createdUserId}}',
              host: ['{{baseUrl}}'],
              path: ['demo-api', 'users', '{{createdUserId}}'],
            },
          },
        },
      ],
    },
  ],
};
