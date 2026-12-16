# Resource-specific Documentation

In general, the Deploy CLI resource configuration files closely match the payload schemas of the [Management API](https://auth0.com/docs/api/management/v2).

However, there are some notable nuances to be aware of:

## Client Grants

The Deploy CLI's own client grant is intentionally not exported nor configurable by itself. This is done to prevent breaking changes, otherwise the tool could potentially revoke access or otherwise crash in the midst of an import. In a multi-tenant, multi-environment context, it is expect that new tenants will have a designated client already established for the Deploy CLI, as mentioned in the [getting started instructions](./../README.md#create-a-dedicated-auth0-application).

### Anonymous Sessions subject type

Client grants support a `subject_type` field, which is one of `client`, `user`, or `anonymous_user`. Setting `subject_type: anonymous_user` authorizes a client to obtain anonymous-session access tokens for the given audience. This is the grant that a resource server's `require_client_grant` anonymous policy checks for (see the Resource Servers section below).

`subject_type` is immutable. If the `subject_type` of an existing grant changes, the Deploy CLI deletes the old grant and creates a new one rather than updating it in place.

- `subject_type` (string): One of `client`, `user`, `anonymous_user`.

```yaml
clientGrants:
  - client_id: My Application
    audience: https://api.example.com/
    subject_type: anonymous_user
    scope:
      - read:widgets
```

## Prompts

The prompts resource allows you to configure Universal Login pages, including custom text, custom HTML partials, and screen renderers.

**Custom Text**: Multilingual text translations follow a hierarchy - language code → prompt ID → screen ID → text ID.

**Partials**: Custom HTML that can be injected at specific insertion points in prompts.

**Screen Renderers**: Configure rendering settings for specific prompt-screen combinations. Refer to the [Advanced Customizations documentation](https://auth0.com/docs/customize/login-pages/advanced-customizations/getting-started/configure-acul-screens) for more details.

**YAML Example**

```
Folder structure when in YAML mode.

./prompts/
    /screenRenderSettings
        /signup-id_signup-id.json
        /login-id_login-id.json
        /login-passwordless_login-passwordless-email-code.json
        /login-passwordless_login-passwordless-sms-otp.json
./tenant.yaml
```

```yaml
# Contents of ./tenant.yaml
prompts:
  identifier_first: false
  universal_login_experience: new
  webauthn_platform_first_factor: false
  customText:
    en:
      login:
        login:
          description: Login description in english
          buttonText: Button text
      passkeys:
        passkey-enrollment:
          title: Create a passkey for ${clientName}
          createButtonText: Create a passkey
  partials:
    login:
      login:
        form-content-start: |
          <div class="custom-login-banner">
            <p>Welcome! Please log in to continue.</p>
          </div>
    passkeys:
      passkeys-enrollment:
        form-content-start: |
          <div class="passkey-enrollment-header">
            <p>Enhance your account security by creating a passkey.</p>
          </div>
      passkeys-enrollment-local:
        form-footer-end: |
          <div class="passkey-local-enrollment-info">
            <p>This passkey will be saved to this device only.</p>
          </div>
  screenRenderers:
    - signup-id:
        signup-id: ./prompts/screenRenderSettings/signup-id_signup-id.json
    - login-passwordless:
        login-passwordless-email-code: ./prompts/screenRenderSettings/login-passwordless_login-passwordless-email-code.json
        login-passwordless-sms-otp: ./prompts/screenRenderSettings/login-passwordless_login-passwordless-sms-otp.json
```

Directory example:

```text
Folder structure when in directory mode.

./prompts/
  ./partials/
    ./login/
      ./login/
        ./form-content-start.liquid
    ./passkeys/
      ./passkeys-enrollment/
        ./form-content-start.liquid
      ./passkeys-enrollment-local/
        ./form-footer-end.liquid
  ./screenRenderSettings/
    ./signup-id_signup-id.json
    ./login-id_login-id.json
    ./login-passwordless_login-passwordless-email-code.json
    ./login-passwordless_login-passwordless-sms-otp.json
    ./login-password_login-password.json
    ./signup-password_signup-password.json
  ./custom-text.json
  ./partials.json
  ./prompts.json
```

In directory mode, `partials.json` is a manifest that maps each insertion point to its `.liquid` file (paths are relative to the `prompts/` directory):

Contents of `custom-text.json`:

```json
{
  "en": {
    "login": {
      "login": {
        "description": "Login description in english",
        "buttonText": "Button text"
      }
    },
    "passkeys": {
      "passkey-enrollment": {
        "title": "Create a passkey for ${clientName}",
        "createButtonText": "Create a passkey"
      }
    }
  }
}
```

Contents of `partials.json`:

```json
{
  "login": [
    {
      "login": [
        {
          "name": "form-content-start",
          "template": "partials/login/login/form-content-start.liquid"
        }
      ]
    }
  ],
  "passkeys": [
    {
      "passkeys-enrollment": [
        {
          "name": "form-content-start",
          "template": "partials/passkeys/passkeys-enrollment/form-content-start.liquid"
        }
      ],
      "passkeys-enrollment-local": [
        {
          "name": "form-footer-end",
          "template": "partials/passkeys/passkeys-enrollment-local/form-footer-end.liquid"
        }
      ]
    }
  ]
}
```

Contents of `partials/login/login/form-content-start.liquid`:

```liquid
<div class="login-notice">
  Welcome back! Please log in to continue.
</div>
```

Contents of `partials/passkeys/passkeys-enrollment/form-content-start.liquid`:

```liquid
<div class="passkey-enrollment-header">
  <p>Enhance your account security by creating a passkey.</p>
  <p>Passkeys provide a faster and more secure way to sign in.</p>
</div>
```

Contents of `screenRenderSettings/signup-id_signup-id.json`:

```json
{
  "prompt": "signup-id",
  "screen": "signup-id",
  "rendering_mode": "advanced",
  "context_configuration": ["branding.settings", "branding.themes.default"],
  "default_head_tags_disabled": false,
  "head_tags": [
    {
      "tag": "script",
      "attributes": {
        "src": "URL_TO_YOUR_ASSET",
        "async": true,
        "defer": true,
        "integrity": ["ASSET_SHA"]
      }
    }
  ],
  "filters": {
    "match_type": "includes_any",
    "clients": [
      {
        "id": "SeunfRe6p8EXxV6I0g9kMYdT1DxpfC38",
        "metadata": { "key1": "value1" }
      }
    ]
  },
  "use_page_template": false
}
```

## Connections (Google Workspace directory provisioning)

The Deploy CLI supports managing the `directory_provisioning_configuration` for Google Workspace (`google-apps`) connections. Only `google-apps` connections are processed for directory provisioning; other strategies will ignore this block. Deleting directory provisioning requires `AUTH0_ALLOW_DELETE=true`.

The `mapping` array pairs Auth0 user fields with IdP fields, and `synchronize_automatically` controls whether Auth0 runs scheduled sync jobs for the connection.

The `synchronize_groups` field controls group provisioning. Accepted values are `off`, `all`, and `selected`. When set to `selected`, the `synchronized_groups` array specifies which Google Workspace groups to sync. Each group object contains `id` (required) and optional metadata fields `name`, `email`, and `direct_members_count` populated by the API.

**YAML Example**

```yaml
connections:
  - name: google-workspace
    strategy: google-apps
    options:
      domain: example.com
      tenant_domain: example.com
      client_id: 'some_client_id'
      client_secret: 'some_client_secret'
      api_enable_groups: true
      api_enable_users: true
    directory_provisioning_configuration:
      mapping:
        - auth0: email
          idp: mail
        - auth0: name
          idp: displayName
      synchronize_automatically: false
      synchronize_groups: selected
      synchronized_groups:
        - id: 'group-id-1'
          name: 'Engineering'
          email: 'engineering@example.com'
          direct_members_count: 42
        - id: 'group-id-2'
          name: 'Design'
          email: 'design@example.com'
          direct_members_count: 10
```

**Directory Example**

```
./connections/google-apps-directory-provisioning.json
```

```json
{
  "name": "google-apps-directory-provisioning",
  "strategy": "google-apps",
  "enabled_clients": ["My SPA"],
  "options": {
    "domain": "example.com",
    "tenant_domain": "example.com",
    "client_id": "some_client_id",
    "client_secret": "some_client_secret",
    "api_enable_groups": true,
    "api_enable_users": true
  },
  "directory_provisioning_configuration": {
    "mapping": [
      { "auth0": "email", "idp": "mail" },
      { "auth0": "name", "idp": "displayName" }
    ],
    "synchronize_automatically": false,
    "synchronize_groups": "selected",
    "synchronized_groups": [
      {
        "id": "group-id-1",
        "name": "Engineering",
        "email": "engineering@example.com",
        "direct_members_count": 42
      },
      {
        "id": "group-id-2",
        "name": "Design",
        "email": "design@example.com",
        "direct_members_count": 10
      }
    ]
  }
}
```

## Connections (OIDC and Okta token endpoint authentication options)

For enterprise connections with strategy `oidc` or `okta`, the Deploy CLI supports these optional fields under `connections[].options`:

- `token_endpoint_auth_signing_alg` (string): Allowed values are `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `ES256`, `ES384`.
- `id_token_signed_response_algs` (string[]): Allow-list for incoming ID token signing algorithms. Allowed values are `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `ES256`, `ES384`.
- `token_endpoint_jwtca_aud_format` (string): Allowed values are `issuer` or `token_endpoint`.

**YAML Example**

```yaml
connections:
  - name: enterprise-oidc
    strategy: oidc
    enabled_clients:
      - My SPA
    options:
      type: back_channel
      issuer: https://example-idp.com
      jwks_uri: https://example-idp.com/.well-known/jwks.json
      token_endpoint_auth_signing_alg: RS384
      id_token_signed_response_algs:
        - RS256
        - RS384
      token_endpoint_jwtca_aud_format: token_endpoint
```

**Directory Example**

```
./connections/enterprise-oidc.json
```

```json
{
  "name": "enterprise-oidc",
  "strategy": "oidc",
  "enabled_clients": ["My SPA"],
  "options": {
    "type": "back_channel",
    "issuer": "https://example-idp.com",
    "jwks_uri": "https://example-idp.com/.well-known/jwks.json",
    "token_endpoint_auth_signing_alg": "RS384",
    "id_token_signed_response_algs": ["RS256", "RS384"],
    "token_endpoint_jwtca_aud_format": "token_endpoint"
  }
}
```

## Connections (Cross App Access — Requesting Application)

> **Early Access:** Requires this feature to be enabled on the tenant.

For enterprise connections with strategy `oidc`, `okta` or `samlp`, the Deploy CLI supports configuring the connection as a Requesting Application for Cross App Access via the top-level `cross_app_access_requesting_app` field:

- `cross_app_access_requesting_app.active` (boolean): Set to `true` to enable the connection as a Requesting Application for Cross App Access. Defaults to `true`.

**SAML (`samlp`) connections**

For `samlp`, the IdP token endpoint is configured through these `options` fields (all optional, shared with OIDC/Okta): `client_id`, `client_secret`, `discovery_url`, `oidc_metadata`, `token_endpoint_auth_method` (`client_secret_post` or `private_key_jwt`), `token_endpoint_auth_signing_alg` and `token_endpoint_jwtca_aud_format` (`issuer` or `token_endpoint`).

- `active: true` and `token_endpoint_auth_method: private_key_jwt` need the Cross App Access SAML feature enabled on the tenant; the Management API returns `400 operation_not_supported` otherwise.
- If the feature is later disabled on the tenant, the API stops returning `cross_app_access_requesting_app` on export, and an import that still sends `active: true` for that connection fails with the same `400`.
- Activating the requesting app also needs `options.oidc_metadata.token_endpoint`, either set directly or populated from `discovery_url`; the Management API returns `400 operation_not_supported` without it.
- `client_secret` is exported as the placeholder `##CONNECTIONS_SAMLP_SECRET##`. On import, set the real value with `AUTH0_KEYWORD_REPLACE_MAPPINGS` (`{"CONNECTIONS_SAMLP_SECRET": "<secret>"}`). The placeholder is shared by every `samlp` connection, so a mapping sets the same secret on all of them. If it is left unresolved, the secret already stored on each connection is kept and a warning is logged. Send `client_secret: ""` or `null` to clear it. `AUTH0_EXPORT_SECRETS: true` exports the real values instead.
- Sending `active: false` on a connection that is currently active turns the role off. Omitting `cross_app_access_requesting_app` leaves it unchanged.

**YAML Example**

```yaml
connections:
  - name: enterprise-oidc
    strategy: oidc
    cross_app_access_requesting_app:
      active: true
    options:
      type: back_channel
      issuer: https://example-idp.com
      jwks_uri: https://example-idp.com/.well-known/jwks.json
```

**Directory Example**

```
./connections/enterprise-oidc.json
```

```json
{
  "name": "enterprise-oidc",
  "strategy": "oidc",
  "cross_app_access_requesting_app": {
    "active": true
  },
  "options": {
    "type": "back_channel",
    "issuer": "https://example-idp.com",
    "jwks_uri": "https://example-idp.com/.well-known/jwks.json"
  }
}
```

## Connections (Cross App Access — Resource Application)

> **Early Access:** Part of the XAA (Cross App Access) — Auth0 as Resource Application Authorization Server feature.

The Deploy CLI supports configuring a connection as a Resource Application for Cross App Access via the top-level `cross_app_access_resource_app` field. This is supported for enterprise connections including SAML (`strategy: samlp`) and OIDC (`strategy: oidc`).

- `cross_app_access_resource_app.status` (`"enabled"` | `"disabled"`): Enables or disables the connection as a Resource Application for Cross App Access.

For SAML connections, the `discovery_url` and `oidc_metadata` connection options — previously only supported for OIDC connections — are now also accepted under `options`.

**YAML Example**

```yaml
connections:
  - name: enterprise-saml
    strategy: samlp
    cross_app_access_resource_app:
      status: enabled
    options:
      discovery_url: https://example-idp.com/.well-known/openid-configuration
      oidc_metadata:
        issuer: https://example-idp.com
```

**Directory Example**

```
./connections/enterprise-saml.json
```

```json
{
  "name": "enterprise-saml",
  "strategy": "samlp",
  "cross_app_access_resource_app": {
    "status": "enabled"
  },
  "options": {
    "discovery_url": "https://example-idp.com/.well-known/openid-configuration",
    "oidc_metadata": {
      "issuer": "https://example-idp.com"
    }
  }
}
```

## Clients (Cross App Access — Identity Assertion Authorization Grant)

> **Early Access:** Part of the XAA (Cross App Access) — Auth0 as Resource Application Authorization Server feature.

The Deploy CLI supports the `identity_assertion_authorization_grant` property on clients, which enables the client to participate in Cross App Access (ID-JAG) token exchange.

- `identity_assertion_authorization_grant.active` (boolean): Set to `true` to enable ID-JAG exchange for the client.

```yaml
clients:
  - name: My XAA Client
    identity_assertion_authorization_grant:
      active: true
```

## Clients (Anonymous Sessions)

The Deploy CLI supports the `anonymous_sessions` property on clients, which controls whether the client can start anonymous sessions.

- `anonymous_sessions.active` (boolean): Set to `true` to enable anonymous sessions for the client.

**YAML Example**

```yaml
clients:
  - name: My Application
    anonymous_sessions:
      active: true
```

**Directory Example**

```json
{
  "name": "My Application",
  "anonymous_sessions": {
    "active": true
  }
}
```

## Clients (OIDC support)

The Deploy CLI supports the `oidc_support` property on clients, which controls whether a client may use OpenID Connect flows and which optional profile scopes it may request. It is mainly used to opt strict third-party clients in to OIDC.

> ⚠️ **NOTE:** This feature must be enabled on the tenant. The property is only available on OIDC-conformant clients (`oidc_conformant: true`). If the feature isn't enabled for the tenant, the Deploy CLI skips `oidc_support` for that client, logs a warning, and applies the rest of the client's configuration.

- `oidc_support.is_allowed` (boolean, required): Whether the client may use OIDC.
- `oidc_support.allowed_scopes` (array): Optional scopes the client may request: `profile`, `email`, `address`, `phone`. `openid` is implied by `is_allowed: true` and is not a valid entry.
- `oidc_support.allow_all_scopes` (boolean): Allows all of the optional scopes above.

When `is_allowed` is `true`, `is_allowed` on its own allows OIDC with no optional scopes. `allow_all_scopes: true` cannot be combined with `allowed_scopes`, and `allow_all_scopes: false` requires `allowed_scopes`. When `is_allowed` is `false`, set neither. `oidc_support` is replaced as a whole on update, so always provide the complete value. It cannot be cleared from config; set it to the value you want.

For [CIMD clients](#clients-client-id-metadata-document), `oidc_support` is applied when the client is updated. The first deploy only registers the client, so deploy again to apply it.

On a tenant without the feature, `--dry-run` still lists a client that sets `oidc_support` as an update, because the field is only skipped when the import writes it.

**Export behavior:** a client that has no stored value is returned by the Management API with a default (`{ is_allowed: false }` for strict third-party clients, otherwise `{ is_allowed: true, allow_all_scopes: true }`). Exports leave `oidc_support` out when it equals that default, so only values that differ from it are written. A client with no `oidc_support` in the config keeps whatever the tenant has.

**YAML Example**

```yaml
clients:
  - name: My Third-Party Application
    oidc_conformant: true
    oidc_support:
      is_allowed: true
      allowed_scopes:
        - profile
        - email
```

**Directory Example**

```json
{
  "name": "My Third-Party Application",
  "oidc_conformant": true,
  "oidc_support": {
    "is_allowed": true,
    "allowed_scopes": ["profile", "email"]
  }
}
```

## Clients (Google account linking)

The Deploy CLI supports the `google_account_linking` property on clients, which enables the Google streamlined account linking flow for a client.

> ⚠️ **NOTE:** This is an Early Access feature that must be enabled on the tenant. If it isn't enabled, the Deploy CLI skips `google_account_linking` for that client, logs a warning, and applies the rest of the client's configuration.

- `google_account_linking.allow_streamlined_linking` (boolean): Enables the Google streamlined account linking flow for the client.

The Management API only accepts `allow_streamlined_linking: true` on confidential clients (`token_endpoint_auth_method` other than `none`) that are OIDC-conformant, are first-party or strict third-party, and do not set `organization_usage` to `allow` or `require`. Setting it to `false` has no such restrictions. An empty object is rejected.

Set `google_account_linking: null` to clear the configuration on an existing client. When creating a client, `null` is ignored. A client with no `google_account_linking` in the config keeps whatever the tenant has.

For [CIMD clients](#clients-client-id-metadata-document), `google_account_linking` is applied when the client is updated. The first deploy only registers the client, so deploy again to apply it.

On a tenant without the feature, `--dry-run` still lists a client that sets `google_account_linking` as an update, because the field is only skipped when the import writes it.

**YAML Example**

```yaml
clients:
  - name: My Application
    oidc_conformant: true
    token_endpoint_auth_method: client_secret_post
    google_account_linking:
      allow_streamlined_linking: true
```

**Directory Example**

```json
{
  "name": "My Application",
  "oidc_conformant": true,
  "token_endpoint_auth_method": "client_secret_post",
  "google_account_linking": {
    "allow_streamlined_linking": true
  }
}
```

## Workload Federation

Workload Federation lets a workload, such as a CI job, authenticate as an Auth0 client with a token from an external identity provider instead of a client secret. It has two parts: workload identity issuers, which describe the identity providers you trust, and clients that use the `workload_federation` authentication method.

> ⚠️ **NOTE:** This is an Early Access feature that must be enabled on the tenant. The Deploy CLI application also needs the `create`, `read`, `update` and `delete` `workload_identity_issuers` scopes, and the `create:client_credentials` and `update:client_credentials` scopes to set the method on a client. Without the issuer scopes an export warns about the missing scope and leaves `workloadIdentityIssuers` out.

### Workload identity issuers

Issuers are matched by their `issuer` URL, which is unique per tenant. Changing the `issuer` URL in the configuration creates a new issuer instead of renaming the existing one. Issuer ids and timestamps are never exported.

- `issuer` (string): HTTPS URL that identifies the issuer.
- `jwks_uri` (string): HTTPS URL of the keys the issuer publishes.
- `display_name` (string, optional): Human-readable name.
- `mappings` (array, optional): Claim mappings, each with a `source_claim` from the incoming token and the `target_claim` that client rules refer to. When no mapping targets `subject`, the Management API adds a `sub` to `subject` mapping.

When updating an issuer, leaving out `display_name` or `mappings` keeps the current value, and `display_name: null` clears the name. A `mappings` list with no `subject` target shows as an update in `--dry-run`, because the Management API adds the `sub` to `subject` mapping and the stored list then differs from yours; include that mapping to avoid it.

On a tenant where the feature is not enabled, an export leaves `workloadIdentityIssuers` out, and an import skips it with a warning. The default `--dry-run` view hides that warning; set `AUTH0_DEBUG=true` to see it.

Issuers are deployed before clients, so a client can reference an issuer created in the same deploy. Issuers removed from the configuration are deleted after clients, when `AUTH0_ALLOW_DELETE` is enabled, because the Management API refuses to delete an issuer that a client still uses. To delete every issuer, set `workloadIdentityIssuers: []`. An issuer that a client still uses cannot be deleted. The import fails validation, before anything is written, with an error naming the issuer and its clients. This covers clients that stay in the configuration and clients in `AUTH0_EXCLUDED_CLIENTS`; clients removed from the configuration do not count, because they are deleted first.

### Clients using Workload Federation

Set the method with `client_authentication_methods.workload_federation`. The issuer is written by its `issuer` URL in the `issuer_id` field, and the Deploy CLI resolves it to the id on import.

- `issuer_id` (string): The `issuer` URL of the workload identity issuer the client trusts.
- `rules` (array, optional): Rules a token must match, each with a `claim` that the issuer maps (a `target_claim`) and a `pattern`, either an exact value or a prefix ending in `*`. Every rule must match, and a claim can be used by one rule only.

The Management API fixes the shape of these clients. It rejects unsupported properties even when empty, such as `callbacks: []`, and rejects `client_id`, `client_secret` and `token_endpoint_auth_method`. A client read back from the tenant has none of them, so an exported client can be deployed as it is.

A client that uses the method cannot be created without it, so on a tenant where the feature is not enabled, the import and `--dry-run` fail validation, before anything is written, instead of creating an ordinary client. When its `issuer_id` matches no issuer, the import fails with an error as well, but only once the clients are processed, so the issuers of the same configuration have been deployed by then. A `--dry-run` does not report an unknown `issuer_id`, because the issuer may be created by the same configuration.

The method can only be set when a client is created, and the authentication method of a client cannot be changed afterwards. The Deploy CLI fails validation, before anything is written, if the configuration sets `workload_federation` on an existing client without it; `--dry-run` reports the same error. On an existing Workload Federation client, `issuer_id` and `rules` can be changed. Both are replaced as a whole, so to clear the rules, keep `issuer_id` and remove `rules`. A client that leaves out `client_authentication_methods` keeps its method. `--dry-run` does not preview the removal of `rules`; the import clears them. Clients listed in `AUTH0_EXCLUDED_CLIENTS` are not checked or written.

An export writes the issuer of a client as its URL, also when `workloadIdentityIssuers` is excluded from that export. If the issuers cannot be read, the issuer id is exported as it is, with a warning, and it is not portable to another tenant.

**YAML Example**

```yaml
workloadIdentityIssuers:
  - display_name: GitHub Actions
    issuer: https://token.actions.githubusercontent.com
    jwks_uri: https://token.actions.githubusercontent.com/.well-known/jwks
    mappings:
      - source_claim: sub
        target_claim: subject
      - source_claim: repository
        target_claim: repository

clients:
  - name: My Workload
    client_authentication_methods:
      workload_federation:
        issuer_id: https://token.actions.githubusercontent.com
        rules:
          - claim: repository
            pattern: acme/*
```

**Directory Example**

`workload-identity-issuers/token.actions.githubusercontent.com.json`

```json
{
  "display_name": "GitHub Actions",
  "issuer": "https://token.actions.githubusercontent.com",
  "jwks_uri": "https://token.actions.githubusercontent.com/.well-known/jwks",
  "mappings": [
    { "source_claim": "sub", "target_claim": "subject" },
    { "source_claim": "repository", "target_claim": "repository" }
  ]
}
```

`clients/My Workload.json`

```json
{
  "name": "My Workload",
  "client_authentication_methods": {
    "workload_federation": {
      "issuer_id": "https://token.actions.githubusercontent.com",
      "rules": [{ "claim": "repository", "pattern": "acme/*" }]
    }
  }
}
```

## Databases

When managing database connections, the values of `options.customScripts` point to specific javascript files relative to
the path of the output folder. Otherwise, the payload closely matches that of the [Management API](https://auth0.com/docs/api/management/v2#!/Connections/post_connections).

**YAML Example**

```
Folder structure when in YAML mode.

./databases/
    /Username-Password-Authentication
        /change_password.js
        /create.js
        /delete.js
        /get_user.js
        /login.js
        /verify.js
./tenant.yaml
```

```yaml
# Contents of ./tenant.yaml
databases:
  - name: Username-Password-Authentication
    # ...
    options:
      # ...
      customScripts:
        change_password: ./databases/Username-Password-Authentication/change_password.js
        create: ./databases/Username-Password-Authentication/create.js
        delete: ./databases/Username-Password-Authentication/delete.js
        get_user: ./databases/Username-Password-Authentication/get_user.js
        login: ./databases/Username-Password-Authentication/login.js
        verify: ./databases/Username-Password-Authentication/verify.js
```

**Directory Example**

```
Folder structure when in directory mode.

./database-connections/
    ./Username-Password-Authentication/
        ./change_password.js
        ./create.js
        ./database.json
        ./delete.js
        ./get_user.js
        ./login.js
        ./verify.js
```

Contents of `database.json`

```json
{
  "options": {
    "customScripts": {
      "change_password": "./change_password.js",
      "create": "./create.js",
      "delete": "./delete.js",
      "get_user": "./get_user.js",
      "login": "./login.js",
      "verify": "./verify.js"
    }
  }
}
```

### Passkey signup behavior — `authentication_methods.passkey.signup_behavior`

> **Early Availability:** requires this feature to be enabled on your tenant. Without it, the Management API rejects any create or update that includes `passkey.signup_behavior` with a 400 (`Passkey signup_behavior is not enabled for this tenant`) and does not return the property. Remove `passkey.signup_behavior` from configs exported from a tenant with the feature enabled before importing them into a tenant without it; `--dry-run` cannot detect this. `password.signup_behavior` is a separate setting and is not affected.

`options.authentication_methods.passkey.signup_behavior` controls whether the passkey enrollment prompt is shown during signup. Allowed values are `allow` and `block`. Setting it to `allow` on a connection that is not passkey-ready (for example, one with `requires_username: true`) fails with a 400 from the Management API.

If `signup_behavior` is omitted from a `passkey` block, Auth0 currently sets it to `allow` when `passkey.enabled` is `true` and `block` otherwise (observed during Early Availability; may change). Set it explicitly to keep the value stable across deploys.

When `authentication_methods` is present in your config, it is sent as a whole object on update, so include every method you want to keep (for example `password`) alongside `passkey`. Any setting left out is reset to its Auth0 default. When `authentication_methods` is omitted from the config entirely, the existing tenant value is preserved.

**YAML Example**

```yaml
databases:
  - name: Username-Password-Authentication
    options:
      authentication_methods:
        password:
          enabled: true
        passkey:
          enabled: true
          signup_behavior: allow
```

**Directory Example**

Contents of `database.json`

```json
{
  "options": {
    "authentication_methods": {
      "password": { "enabled": true },
      "passkey": { "enabled": true, "signup_behavior": "allow" }
    }
  }
}
```

## Resource Servers

Resource servers (APIs) configuration supports the Management API payload schema. The following fields are supported:

**YAML Example**

```yaml
resourceServers:
  - name: My API
    identifier: https://api.example.com
    proof_of_possession:
      mechanism: dpop
      required: true
      required_for: public_clients
```

**Directory Example**

```json
{
  "name": "My API",
  "identifier": "https://api.example.com",
  "proof_of_possession": {
    "mechanism": "mtls",
    "required": true,
    "required_for": "all_clients"
  }
}
```

### Auth0 My Account API — `authorization_policy`

The `authorization_policy` field can be set on the **Auth0 My Account API** resource server (the system resource server with identifier `https://<tenant-domain>/me/`) when this feature is enabled on the tenant. It specifies an Authentication Context Class Reference (ACR) policy that controls the authentication assurance requirements for access tokens issued to that API.

**YAML Example**

```yaml
resourceServers:
  - name: Auth0 My Account API
    identifier: https://your-tenant.auth0.com/me/
    authorization_policy:
      policy_id: '019b76da-a800-73c9-b656-b349ae415c17'
```

To clear the policy, set it to `null`:

```yaml
resourceServers:
  - name: Auth0 My Account API
    identifier: https://your-tenant.auth0.com/me/
    authorization_policy: null
```

**Directory Example**

```json
{
  "name": "Auth0 My Account API",
  "identifier": "https://your-tenant.auth0.com/me/",
  "authorization_policy": {
    "policy_id": "019b76da-a800-73c9-b656-b349ae415c17"
  }
}
```

> **Note:** `authorization_policy` is only accepted by the Auth0 API for the My Account resource server and only when this feature is enabled on the tenant.

### Consent Non-repudiation — `require_consent_non_repudiation`

The `require_consent_non_repudiation` field is a boolean that can be set on your own resource servers (the APIs that rich authorization requests are made for) when this feature is enabled on the tenant. When `true`, the authorization server rejects consent decisions that do not include a valid signature and `kid`, so the approver cannot later deny a consent they granted. Defaults to `false`.

**YAML Example**

```yaml
resourceServers:
  - name: My API
    identifier: https://api.example.com
    require_consent_non_repudiation: true
```

**Directory Example**

```json
{
  "name": "My API",
  "identifier": "https://api.example.com",
  "require_consent_non_repudiation": true
}
```

> **Note:** `require_consent_non_repudiation` requires this feature to be enabled on the tenant. It is currently not accepted on the system **Auth0 My Account API** resource server.

### Universal Commerce Protocol (UCP) — `type`

> **Early Access.** Requires this feature to be enabled on the tenant.

The `type` field declares a resource server as a Universal Commerce Protocol server. The only accepted value is `universal_commerce_protocol_server`. Doing so marks the API for UCP billing and merges its scopes into `scopes_supported` in the tenant's discovery metadata (`/.well-known/oauth-authorization-server` and `/.well-known/openid-configuration`).

Constraints enforced by the Auth0 API:

- Only **one** resource server per tenant can have `type: universal_commerce_protocol_server`. The Deploy CLI rejects a config with more than one before calling the API.
- Scopes beginning with `dev.ucp` are reserved for UCP-typed resource servers; any other resource server with one is rejected with `400`.
- Setting `type` on a tenant that is not enabled for UCP fails with a `403`.

**YAML Example**

```yaml
resourceServers:
  - name: Commerce API
    identifier: https://commerce.example.com
    type: universal_commerce_protocol_server
```

To clear the type, set it to `null`. Omitting `type` leaves the existing value unchanged:

```yaml
resourceServers:
  - name: Commerce API
    identifier: https://commerce.example.com
    type: null
```

**Directory Example**

```json
{
  "name": "Commerce API",
  "identifier": "https://commerce.example.com",
  "type": "universal_commerce_protocol_server"
}
```

To move the type to another API, set `type: null` on the current holder and the type on the new one in the same config. The Deploy CLI updates the current holder first so the "only one" rule is never violated mid-deploy. If the current holder has `dev.ucp` scopes, also set `scopes: []` on it; omitting `scopes` leaves them in place, and the API rejects the update. The Deploy CLI warns when `type: null` is combined with `dev.ucp` scopes.

The current holder must be released in the same config. The Deploy CLI logs a warning (during `--dry-run` it shows with `AUTH0_DEBUG=true`), and the API returns `409`, when another resource server is given the type but the holder is missing `type: null` (omitting `type` leaves it unchanged), is excluded by name through `AUTH0_EXCLUDED_RESOURCE_SERVERS`, or is removed from the config while `AUTH0_ALLOW_DELETE` is not `true`.

Notes:

- Resource servers that don't hold the type have no `type` property in API responses, so exports are unchanged for them.
- `type: null` is accepted whether or not the tenant has this feature enabled. Setting `universal_commerce_protocol_server` without the feature enabled fails with `403`.

### Online Refresh Tokens — `allow_online_access` and `allow_online_access_with_ephemeral_sessions`

The `allow_online_access` field enables issuance of Online Refresh Tokens (ORTs) for a resource server. ORTs are stateless, non-rotating tokens bound to the Auth0 session lifetime — when the session expires or is revoked, the ORT becomes invalid.

`allow_online_access_with_ephemeral_sessions` permits ORT issuance even when the session uses a non-persistent (ephemeral) cookie. This field can only be set to `true` if `allow_online_access` is also `true`.

Both fields default to `false` and require this feature to be enabled on the tenant.

**YAML Example**

```yaml
resourceServers:
  - name: My API
    identifier: https://api.example.com
    allow_online_access: true
    allow_online_access_with_ephemeral_sessions: false
```

**Directory Example**

```json
{
  "name": "My API",
  "identifier": "https://api.example.com",
  "allow_online_access": true,
  "allow_online_access_with_ephemeral_sessions": false
}
```

### Anonymous Sessions: `subject_type_authorization.anonymous_user`, `token_lifetime_for_anonymous_access_tokens`, and `access_token.claims_mapping`

The Deploy CLI supports the resource server fields that configure anonymous-session access tokens:

- `subject_type_authorization.anonymous_user.policy` (string): The access policy for anonymous user flows. One of `deny_all` or `require_client_grant`. This sits alongside the existing `user` and `client` policies. Note that `subject_type_authorization` does not allow unknown properties, so `anonymous_user` must be spelled exactly as shown.
- `token_lifetime_for_anonymous_access_tokens` (number): Expiration value, in seconds, for anonymous-session access tokens issued for this API.
- `access_token.claims_mapping.custom_claims` (array): Custom claims to emit in anonymous-session access tokens. Each rule maps a value read from the anonymous-session context onto a named access-token claim, and has two fields:
  - `name` (string): The access-token claim name to emit.
  - `expression` (string): A restricted dot-path expression read from the anonymous-session context (for example `anonymous_session.metadata.country`).

When the anonymous policy is `require_client_grant`, a client must hold a client grant with `subject_type: anonymous_user` for this audience (see the Client Grants section above).

**YAML Example**

```yaml
resourceServers:
  - name: My API
    identifier: https://api.example.com
    subject_type_authorization:
      user:
        policy: allow_all
      client:
        policy: require_client_grant
      anonymous_user:
        policy: require_client_grant
    token_lifetime_for_anonymous_access_tokens: 3600
    access_token:
      claims_mapping:
        custom_claims:
          - name: country
            expression: anonymous_session.metadata.country
```

**Directory Example**

```json
{
  "name": "My API",
  "identifier": "https://api.example.com",
  "subject_type_authorization": {
    "user": { "policy": "allow_all" },
    "client": { "policy": "require_client_grant" },
    "anonymous_user": { "policy": "require_client_grant" }
  },
  "token_lifetime_for_anonymous_access_tokens": 3600,
  "access_token": {
    "claims_mapping": {
      "custom_claims": [{ "name": "country", "expression": "anonymous_session.metadata.country" }]
    }
  }
}
```

## Universal Login

### Pages

When overriding the Universal Login with custom HTML, the error, login, multi-factor authentication and password reset
contents are organized in specific HTML pages.

**YAML Example**

```
Folder structure when in YAML mode.

./pages/
    /error_page.html
    /guardian_multifactor.html
    /login.html
    /password_reset.html
./tenant.yaml
```

```yaml
# Contents of ./tenant.yaml
pages:
  - name: error_page
    html: ./pages/error_page.html
    show_log_link: false
    url: https://mycompany.org/error
  - name: guardian_multifactor
    enabled: true
    html: ./pages/guardian_multifactor.html
  - name: login
    enabled: false
    html: ./pages/login.html
  - name: password_reset
    enabled: true
    html: ./pages/password_reset.html
```

**Directory Example**

```
Folder structure when in directory mode.

./pages/
    ./error_page.html
    ./error_page.json
    ./guardian_multifactor.html
    ./guardian_multifactor.json
    ./login.html
    ./login.json
    ./password_reset.html
    ./password_reset.json
```

Contents of `login.json`

```json
{
  "name": "login",
  "enabled": false,
  "html": "./login.html"
}
```

Contents of `error_page.json`

```json
{
  "html": "./error_page.html",
  "show_log_link": false,
  "url": "https://mycompany.org/error",
  "name": "error_page"
}
```

Contents of `guardian_multifactor.json`

```json
{
  "enabled": true,
  "html": "./guardian_multifactor.html",
  "name": "guardian_multifactor"
}
```

Contents of `password_reset.json`

```json
{
  "enabled": true,
  "html": "./password_reset.html",
  "name": "password_reset"
}
```

## emailTemplates

When managing email templates, the values of `options.body` and `options.body` point to specific HTML files relative to the path of the output folder. Otherwise, the payload closely matches that of the [Management API](https://auth0.com/docs/api/management/v2#!/Email_Templates/post_email_templates).

**YAML Example**

```
Folder structure when in YAML mode.

./emailTemplates/
    ./verify_email.html
    ./welcome_email.html
    ./password_reset.html
    ./reset_email.html
    ./reset_email_by_code.html
./tenant.yaml
```

```yaml
# Contents of ./tenant.yaml
emailTemplates:
  - template: 'verify_email'
    enabled: true
    syntax: 'liquid'
    from: 'test@email.com'
    subject: 'something'
    body: 'emailTemplates/change_email.html'

  - template: 'welcome_email'
    enabled: true
    syntax: 'liquid'
    from: 'test@email.com'
    subject: 'something'
    body: 'emailTemplates/change_email.html'

  - template: 'password_reset'
    enabled: true
    syntax: 'liquid'
    from: 'test@email.com'
    subject: 'something'
    body: 'emailTemplates/change_email.html'

  - template: 'reset_email_by_code'
    enabled: true
    syntax: 'liquid'
    from: 'test@email.com'
    subject: 'something'
    body: 'emailTemplates/change_email.html'
```

**Directory Example**

```
Folder structure when in directory mode.
./emailTemplates/
    ./welcome_email.html
    ./welcome_email.json
    ./reset_email.html
    ./reset_email.json
    ./reset_email_by_code.html
    ./reset_email_by_code.json
```

Contents of `welcome_email.json`

```json
{
  "name": "welcome_email",
  "enabled": true,
  "html": "./welcome_email.html"
}
```

Contents of `reset_email.json`

```json
{
  "name": "reset_email",
  "enabled": true,
  "html": "./reset_email.html"
}
```

Contents of `reset_email_by_code.json`

```json
{
  "name": "reset_email_by_code",
  "enabled": true,
  "html": "./reset_email_by_code.html"
}
```

## Branding

This resource allows to manage branding within your Auth0 tenant. Auth0 can be customized with a look and feel that aligns with your organization's brand requirements and user expectations. `universal_login` template can be customized (make sure to add `read:custom_domains` scope to export templates).

**YAML Example**

Folder structure when in YAML mode.

```yaml
branding:
  colors:
    page_background: '#FF4F40'
    primary: '#2A2E35'
  favicon_url: https://example.com/favicon.png
  font:
    url: https://example.com/font.woff
  logo_url: https://example.com/logo.png
  templates:
    - template: universal_login
      body: ./branding_templates/universal_login.html
```

**Directory Example**

Folder structure when in directory mode.

```json
{
  "colors": {
    "page_background": "#FF4F40",
    "primary": "#2A2E35"
  },
  "favicon_url": "https://example.com/favicon.png",
  "font": {
    "url": "https://example.com/font.woff"
  },
  "logo_url": "https://example.com/logo.png"
}
```

For `universal_login` template `templates/` will be created.

- `templates/universal_login.html`

```html
<!DOCTYPE html>
<html>
  <head>
    {%- auth0:head -%}
  </head>
  <body>
    {%- auth0:widget -%}
    <div>page teamplate</div>
  </body>
</html>
```

- `templates/universal_login.json`

```json
{
  "template": "universal_login",
  "body": "./universal_login.html"
}
```

## Themes (Identifier display settings)

> **Early Access:** Requires this feature to be enabled on the tenant. When it is not enabled, the Auth0 API rejects a theme write that includes `identifiers` and strips the field from responses.

The Deploy CLI supports configuring identifier display settings on the branding theme via the top-level `identifiers` object. All three members are required when `identifiers` is supplied:

- `identifiers.login_display` (string): Login display mode. One of `separate`, `unified`.
- `identifiers.otp_autocomplete` (boolean): Whether OTP autocomplete is enabled.
- `identifiers.phone_display` (object): Phone number display settings.
  - `identifiers.phone_display.formatting` (string): One of `international`, `regional`.
  - `identifiers.phone_display.masking` (string): One of `hide_country_code`, `mask_digits`, `show_all`.

**YAML Example**

```yaml
themes:
  - displayName: Default theme
    borders: { ... }
    colors: { ... }
    fonts: { ... }
    page_background: { ... }
    widget: { ... }
    identifiers:
      login_display: unified
      otp_autocomplete: true
      phone_display:
        masking: mask_digits
        formatting: international
```

**Directory Example**

```
./themes/Default theme.json
```

```json
{
  "displayName": "Default theme",
  "borders": { "...": "..." },
  "colors": { "...": "..." },
  "fonts": { "...": "..." },
  "page_background": { "...": "..." },
  "widget": { "...": "..." },
  "identifiers": {
    "login_display": "unified",
    "otp_autocomplete": true,
    "phone_display": {
      "masking": "mask_digits",
      "formatting": "international"
    }
  }
}
```

## Tenant Settings (Country codes)

> **Early Access:** Requires this feature to be enabled on the tenant. When it is not enabled, the Auth0 API rejects a tenant settings write that includes `country_codes`.

The Deploy CLI supports configuring phone country code filtering for identifier input via the top-level `country_codes` object in tenant settings:

- `country_codes.list` (array of string): ISO 3166-1 alpha-2 codes (e.g. `US`, `GB`). Must be non-empty and unique.
- `country_codes.mode` (string): Whether the list is an allowlist or denylist. One of `allow`, `deny`.

Set `country_codes: null` to remove filtering (allow all countries).

**YAML Example**

```yaml
tenant:
  country_codes:
    list:
      - US
      - GB
      - CA
    mode: allow
```

**Directory Example**

```
./tenant.json
```

```json
{
  "country_codes": {
    "list": ["US", "GB", "CA"],
    "mode": "allow"
  }
}
```

## Tenant Settings (Anonymous Sessions)

The Deploy CLI supports configuring anonymous session behavior via the top-level `sessions.anonymous` object in tenant settings:

- `sessions.anonymous.lifetime_in_minutes` (integer): The lifetime of an anonymous session, in minutes.
- `sessions.anonymous.activate_cookie` (boolean): Whether to activate the anonymous session cookie.

Other keys under `sessions` are passed through untouched, so unmanaged session settings are preserved.

**YAML Example**

```yaml
tenant:
  sessions:
    anonymous:
      lifetime_in_minutes: 120
      activate_cookie: true
```

**Directory Example**

```
./tenant.json
```

```json
{
  "sessions": {
    "anonymous": {
      "lifetime_in_minutes": 120,
      "activate_cookie": true
    }
  }
}
```

## Tenant Settings (Client ID Metadata Document)

The Deploy CLI supports configuring Client ID Metadata Document (CIMD) support via two top-level tenant settings:

- `client_id_metadata_document_supported` (boolean): Whether the authorization server supports retrieving client metadata from a `client_id` URL.
- `client_id_metadata_document_dynamic_registration_supported` (boolean): Whether CIMD clients can be registered dynamically during the authorization flow. Requires `client_id_metadata_document_supported` to be `true`.

> **Early Access:** `client_id_metadata_document_dynamic_registration_supported` requires this feature to be enabled on the tenant. When it is not enabled, the Auth0 API omits the setting from exports and rejects any tenant settings write that includes it.

Behavior notes:

- Setting `client_id_metadata_document_dynamic_registration_supported: true` together with `client_id_metadata_document_supported: false` fails validation before any API call is made.
- If the configuration sets only one of the two, it is checked against the tenant's current value. Enabling dynamic registration while CIMD support is off on the tenant fails with an error before any tenant settings are written. Disabling CIMD support while dynamic registration is on is reported by `--dry-run`; on import, the Auth0 API rejects the tenant settings update. Set both values in the same configuration to change them together.
- Tenants with this feature enabled export `client_id_metadata_document_dynamic_registration_supported: false` by default. When importing into a tenant without it, a `false` value is dropped automatically so the configuration can be deployed across environments. A `true` value is still sent, and the API's error is reported.

**YAML Example**

```yaml
tenant:
  client_id_metadata_document_supported: true
  client_id_metadata_document_dynamic_registration_supported: true
```

**Directory Example**

```
./tenant.json
```

```json
{
  "client_id_metadata_document_supported": true,
  "client_id_metadata_document_dynamic_registration_supported": true
}
```

## Clients (Client ID Metadata Document)

A CIMD client is declared by setting `external_client_id` to the HTTPS URL of its metadata document. The Deploy CLI creates it via the CIMD register endpoint and matches it on subsequent deploys by `external_client_id`. Only Auth0-side fields (such as `description`, `grant_types`, `web_origins` or `client_metadata`) are updated. Fields sourced from the metadata document are managed by editing that document.

**YAML Example**

```yaml
clients:
  - name: 'My CIMD Client'
    external_client_id: 'https://mcpserver.example.com/.well-known/client.json'
    app_type: 'regular_web'
    grant_types:
      - 'authorization_code'
      - 'refresh_token'
```

**Directory Example**

```
./clients/My CIMD Client.json
```

```json
{
  "name": "My CIMD Client",
  "external_client_id": "https://mcpserver.example.com/.well-known/client.json",
  "app_type": "regular_web",
  "grant_types": ["authorization_code", "refresh_token"]
}
```

The following fields are read-only and are never sent to the API: `external_metadata_type`, `external_metadata_created_by`, `external_metadata_status` and `jwks_uri`. `external_metadata_status` (`available` or `unavailable`) is runtime state and is not exported.

### Dynamically registered CIMD clients

> **Early Access:** Requires this feature to be enabled on the tenant.

When `client_id_metadata_document_dynamic_registration_supported` is enabled, CIMD clients can register themselves during the authorization flow. These clients have `external_metadata_created_by: client` and are not managed by the Deploy CLI:

- They are not exported.
- They are never updated or deleted, even with `AUTH0_ALLOW_DELETE=true`.
- If a configuration contains one (for example, from an older export), it is skipped with a warning and can be removed from the configuration.
- A manual CIMD client whose `external_client_id` is already registered as a dynamic client is skipped with a warning, since Auth0 would reject the registration. Delete the dynamic client in Auth0 to manage that URL from the configuration.
- Credentials (`client_authentication_methods`) are not managed for them; their keys come from the `jwks_uri` in their metadata document.
- Client names in other resources (connections, databases, client grants, organizations) never resolve to a dynamic client. Organizations export dynamic clients by their raw `client_id`, which resolves back to the same client on import.

Manually registered CIMD clients (`external_metadata_created_by: admin`) are unaffected.

## Custom Domains

Custom domains allow you to use your own domain for authentication instead of the default Auth0 domain. The Deploy CLI supports managing custom domains in both directory and YAML modes.

Custom domains have the following key properties:

- `domain`: The custom domain name (required)
- `type`: Certificate management type - either `auth0_managed_certs` or `self_managed_certs` (required)
- `custom_client_ip_header`: Header to use for client IP detection (optional, one of: `true-client-ip`, `cf-connecting-ip`, `x-forwarded-for`, or `null`)
- `tls_policy`: TLS policy to use (defaults to `recommended`)
- `verification_method`: Domain verification method (defaults to `txt`)
- `domain_metadata`: Metadata associated with the custom domain (optional, max 10 properties)
- `relying_party_identifier`: Relying Party ID (rpId) to be used for Passkeys on this custom domain. If not provided or set to null, the full domain will be used. (optional)

**Note**: The `relying_party_identifier` should be a suffix of the domain name. For example, if your domain is `auth.example.com`, the `relying_party_identifier` could be `example.com`.

**YAML Example**

```yaml
# Contents of ./tenant.yaml
customDomains:
  - domain: 'auth.example.com'
    type: 'auth0_managed_certs'
    tls_policy: 'recommended'
    custom_client_ip_header: 'cf-connecting-ip'
    domain_metadata:
      environment: 'production'
      team: 'platform'
    relying_party_identifier: 'example.com'
  - domain: 'login.myapp.com'
    type: 'self_managed_certs'
    verification_method: 'txt'
```

**Directory Example**

```
Folder structure when in directory mode.

./customDomains/
    ./auth.example.com.json
    ./login.myapp.com.json
```

Contents of `auth.example.com.json`:

```json
{
  "domain": "auth.example.com",
  "type": "auth0_managed_certs",
  "tls_policy": "recommended",
  "custom_client_ip_header": "cf-connecting-ip",
  "domain_metadata": {
    "environment": "production",
    "team": "platform"
  },
  "relying_party_identifier": "example.com"
}
```

Contents of `login.myapp.com.json`:

```json
{
  "domain": "login.myapp.com",
  "type": "self_managed_certs",
  "verification_method": "txt"
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2#!/Custom_Domains).

## NetworkACL

Tenant Network Access Control Lists (NetworkACLs) allow you to configure rules that control access to your Auth0 tenant based on IP addresses, geographical locations, and other network criteria. The Deploy CLI supports managing NetworkACLs in both directory and YAML modes.Refer [more](https://auth0.com/docs/secure/tenant-access-control-list/configure-rules) on this.

NetworkACLs have the following key properties:

- `description`: A descriptive name for the rule
- `active`: Boolean indicating if the rule is active
- `priority`: Number (minimum 1) determining the order of rule evaluation (lower numbers have higher priority)
- `rule`: The rule configuration containing:
  - `action`: The action to take (block, allow, log, or redirect)
  - `scope`: The scope of the rule ('management', 'authentication', or 'tenant')
  - `match`, `not_match`, or `match_all`: Criteria for matching requests

The `match` and `not_match` criteria also support an `auth0_managed` array for matching Auth0-managed IP ranges (e.g. `auth0.icloud_relay_proxy`, `auth0.low_reputation`). Each value must follow the pattern `^auth0\.[^.\s]+$`. This is an Early Access feature that must be enabled on the tenant; the API rejects rules using `auth0_managed` with an HTTP 403 if the tenant is not entitled.

Set `match_all: true` for a rule that unconditionally matches all traffic (e.g. block or allow everything within a scope), with no other signal required. `match_all` is mutually exclusive with `match` and `not_match` — a rule may use only one of the three, and combining them is rejected. Only `true` is valid; omit the property rather than setting it to `false`. `match_all` requires this feature to be enabled on the tenant, and the API rejects rules using it with an HTTP 400 if it is not enabled.

**YAML Example**

```yaml
# Contents of ./tenant.yaml
networkACLs:
  - description: 'Allow Specific Countries'
    active: true
    priority: 2
    rule:
      action:
        allow: true
      scope: 'authentication'
      match:
        geo_country_codes: ['US', 'CA']
  - description: 'Redirect Specific User Agents'
    active: true
    priority: 3
    rule:
      action:
        block: true
      scope: 'management'
      not_match:
        user_agents: ['BadBot/1.0']
  - description: 'Block iCloud Private Relay Exits'
    active: true
    priority: 4
    rule:
      action:
        block: true
      scope: 'tenant'
      match:
        auth0_managed: ['auth0.icloud_relay_proxy']
  - description: 'Block All Tenant Traffic'
    active: true
    priority: 99
    rule:
      action:
        block: true
      scope: 'tenant'
      match_all: true
```

**Directory Example**

```
Folder structure when in directory mode.

./networkACLs/
    ./Allow Specific Countries-p-2.json
    ./Redirect Specific User Agents-p-3.json
    ./Block iCloud Private Relay Exits-p-4.json
    ./Block All Tenant Traffic-p-99.json
```

Contents of `Allow Specific Countries-p-2.json`:

```json
{
  "description": "Allow Specific Countries",
  "active": true,
  "priority": 2,
  "rule": {
    "action": {
      "allow": true
    },
    "scope": "authentication",
    "match": {
      "geo_country_codes": ["US", "CA"]
    }
  }
}
```

Contents of `Redirect Specific User Agents-p-3.json`:

```json
{
  "description": "Redirect Specific User Agents",
  "active": true,
  "priority": 3,
  "rule": {
    "action": {
      "block": true
    },
    "scope": "management",
    "match": {
      "user_agents": ["BadBot/1.0"]
    }
  }
}
```

Contents of `Block iCloud Private Relay Exits-p-4.json`:

```json
{
  "description": "Block iCloud Private Relay Exits",
  "active": true,
  "priority": 4,
  "rule": {
    "action": {
      "block": true
    },
    "scope": "tenant",
    "match": {
      "auth0_managed": ["auth0.icloud_relay_proxy"]
    }
  }
}
```

Contents of `Block All Tenant Traffic-p-99.json`:

```json
{
  "description": "Block All Tenant Traffic",
  "active": true,
  "priority": 99,
  "rule": {
    "action": {
      "block": true
    },
    "scope": "tenant",
    "match_all": true
  }
}
```

## NetworkACL Keys

Network ACL Keys are HMAC signing keys used for [HTTP message signature verification](https://auth0.com/docs/secure/tenant-access-control-list) in Network ACL rules. Each key has a name, an algorithm (`hmac-sha256`), and a server-computed fingerprint. The Deploy CLI supports creating and deleting NetworkACL keys.

> **Note:** This feature must be enabled on your tenant. Contact Auth0 support if the feature is not available on your tenant.

NetworkACL keys have the following properties:

- `name`: Unique name for the key (max 255 characters)
- `alg`: Signing algorithm — currently only `hmac-sha256`
- `value`: The raw key material (**write-only** — never returned by the API, not exported). Supply via keyword replacement (e.g. `##HMAC_KEY_VALUE##`) mapped from an environment variable or CI secret.
- `fingerprint`: SHA-256 fingerprint of the key (read-only, set by the API, exported for reference)

Keys are **immutable** after creation. To rotate a key, delete the old one and create a new one with a different name.

> **Warning:** Deleting a key that is still referenced by an ACL rule will return HTTP 409. Remove all rule references first.

### Supplying the key value

The `value` field is write-only and is never returned by the API. At deploy time, supply it using keyword replacement:

```yaml
# config.json (or environment variables)
# HMAC_KEY_VALUE=<your-secret-key-material>

# tenant.yaml
networkACLKeys:
  - name: my-hmac-key-v1
    alg: hmac-sha256
    value: ##HMAC_KEY_VALUE##
```

If `value` is omitted from the config, the Deploy CLI will log a warning and skip creating that key. This is useful for tracking existing keys (by name and fingerprint) without re-supplying the secret.

**YAML Example**

```yaml
# Contents of ./tenant.yaml
networkACLKeys:
  - name: my-hmac-key-v1
    alg: hmac-sha256
    value: ##HMAC_KEY_VALUE##    # omitted on export; supply at deploy time
    fingerprint: ee66b47a0b3e356a0d7c587bd1e2ed3790b46fdbd657dbeb409f30de76a14cc3
```

**Directory Example**

```
Folder structure when in directory mode.

./network-acl-keys/
    ./my-hmac-key-v1.json
```

Contents of `my-hmac-key-v1.json`:

```json
{
  "name": "my-hmac-key-v1",
  "alg": "hmac-sha256",
  "fingerprint": "ee66b47a0b3e356a0d7c587bd1e2ed3790b46fdbd657dbeb409f30de76a14cc3"
}
```

### Using a key in a NetworkACL rule

Once a key is deployed, reference it by `id` in an ACL rule's `http_message_signature` signal:

```yaml
networkACLs:
  - description: 'Require HMAC signature'
    active: true
    priority: 1
    rule:
      action:
        allow: true
      scope: 'authentication'
      match:
        http_message_signature:
          keys:
            - id: <key-id> # the id returned by the API after key creation
```

## Organizations

The deploy CLI supports managing organizations, including their connections, client grants, discovery domains, and org-to-app entitlement settings.

### Org-to-App Entitlement (`is_app_entitlement_active` / `clients`)

> **Note:** Requires this feature to be enabled on the tenant.

`is_app_entitlement_active` controls whether org-to-app entitlement is active for an organization. When active, the `clients` array specifies which client applications org members are entitled to use for login.

Each entry in `clients` has:

- `client_id` — the **name** of the client application (resolved to the actual ID at deploy time)
- `use_for_member_access` — when `true`, org members can use this client to log in

**YAML Example**

```yaml
organizations:
  - name: my-organization
    display_name: My Organization
    is_app_entitlement_active: true
    clients:
      - client_id: My App
        use_for_member_access: true
```

**Directory Example**

```
./organizations/my-organization.json
```

```json
{
  "name": "my-organization",
  "display_name": "My Organization",
  "is_app_entitlement_active": true,
  "clients": [
    {
      "client_id": "My App",
      "use_for_member_access": true
    }
  ]
}
```

> **Note:** When exporting, `client_id` values are resolved to client **names** for portability across environments. On deploy, names are resolved back to IDs. The M2M application used by the deploy CLI requires the `read:organization_clients`, `create:organization_clients`, `update:organization_clients`, and `delete:organization_clients` scopes.

### Organization Template (`organization_template`)

> **Early Access** — requires Organization Templates to be enabled on the tenant.

`organization_template` is the **name** of the [organization template](#organization-templates) explicitly assigned to the organization. On deploy it is resolved to the template ID, so templates created in the same deploy can be assigned.

- Set it to a template name to assign that template. Any existing assignment is replaced.
- Set it to `null` to unassign the current template. The organization then uses the tenant's default template.
- Omit it to leave the organization's assignment unchanged.

On export, `organization_template` is only written for organizations that have a template explicitly assigned. Organizations that fall back to the tenant's default template have no `organization_template`.

```yaml
organizations:
  - name: my-organization
    display_name: My Organization
    organization_template: Enterprise Template
```

> **Note:** Assigning and unassigning templates requires the `update:organizations` scope. Reading assignments on export requires `read:organization_templates`; without it, `organization_template` is left out of the export.

## PhoneProviders

When managing phone providers, credentials are never exported.

For the Twilio `phoneProvider`, we add the placeholder `##TWILIO_AUTH_TOKEN##` for the credential's `auth_token`, which can be used with keyword replacement.

Refer to [keyword-replacement.md](keyword-replacement.md), [multi-environment-workflow.md](multi-environment-workflow.md), and the [Management API](https://auth0.com/docs/api/management/v2/branding/create-phone-provider) for more details.

**YAML Example**

```yaml
# Contents of ./tenant.yaml
phoneProviders:
  - name: twilio
    configuration:
      sid: 'twilio_sid'
      default_from: '+1234567890'
      delivery_methods:
        - text
        - voice
    disabled: false
    credentials:
      auth_token: '##TWILIO_AUTH_TOKEN##'
```

**Directory Example**

```json
[
  {
    "name": "twilio",
    "disabled": true,
    "configuration": {
      "sid": "twilio_sid",
      "default_from": "+1234567890",
      "delivery_methods": ["text", "voice"]
    },
    "credentials": {
      "auth_token": "##TWILIO_AUTH_TOKEN##"
    }
  }
]
```

## PhoneTemplates

Phone templates allow you to customize the SMS and voice messages sent to users for phone-based authentication.
Refer to the [Management API](https://auth0.com/docs/api/management/v2/branding/get-phone-templates) for more details.

### YAML Example

```yaml
# Contents of ./tenant.yaml
phoneTemplates:
  - type: otp_verify
    disabled: false
    content:
      from: '+12341234567'
      body:
        text: 'Your verification code is {{ code }}'
        voice: 'Your verification code is {{ code }}'
  - type: otp_enroll
    disabled: false
    content:
      from: '+12341234567'
      body:
        text: 'Your enrollment code is {{ code }}'
```

### Directory Example

Create individual JSON files for each template in the `phone-templates` directory:

```text
phone-templates/
├── otp_verify.json
├── otp_enroll.json
├── change_password.json
└── ...
```

Example `phone-templates/otp_verify.json`:

```json
{
  "type": "otp_verify",
  "disabled": false,
  "content": {
    "from": "+12341234567",
    "body": {
      "text": "Your verification code is {{ code }}",
      "voice": "Your verification code is {{ code }}"
    }
  }
}
```

## Connection Profiles

Application specific configuration for use with the OIN Express Configuration feature

The `cross_app_access_resource_app` field controls whether organization admins may enable Cross App Access (XAA) on their Identity Providers:

- `cross_app_access_resource_app.status.default_value` (`"enabled"` | `"disabled"`): The default Cross App Access resource app status.
- `cross_app_access_resource_app.status.allowed_values` (array of `"enabled"` | `"disabled"`): The allowed status values.

`enabled_features` accepts `scim`, `universal_logout` and `directory_sync`, both at the root and in `strategy_overrides`. Profiles created without `enabled_features` get all three by default.

The `provisioning` field configures provisioning for connections created from the profile. It can also be set per strategy in `strategy_overrides.<strategy>.provisioning`, which replaces the root value for that strategy.

- `provisioning.scim.tokens.scopes` (array of `get:users` | `post:users` | `patch:users` | `delete:users` | `put:users`): Scopes granted to SCIM tokens.
- `provisioning.scim.tokens.default_expiry` (integer seconds, or `null` for no expiry): Must be ≤ `max_allowed_expiry`, and cannot be `null` when `max_allowed_expiry` is set.
- `provisioning.scim.tokens.max_allowed_expiry` (integer seconds of at least 900, or `null` for no maximum).
- `provisioning.google_workspace.sync_users` (boolean).

If `provisioning` is omitted on create, the API defaults it to all five SCIM scopes with no expiry. Set it to `null` to reset it to that default.

> **Early Access** — `domain_aliases_config.domain_verification` (`none` | `optional` | `required`) configures domain verification for connections created from the profile. It requires the feature to be enabled on the tenant; otherwise the Management API rejects the whole profile create or update. Set it to `null` to remove it.

### YAML Example

```yaml
# Contents of ./tenant.yaml
connectionProfiles:
  - name: 'Enterprise SSO Profile'
    organization:
      show_as_button: 'required'
      assign_membership_on_login: 'required'
    connection_name_prefix_template: 'org-{organization_name}'
    enabled_features:
      - scim
      - universal_logout
      - directory_sync
    provisioning:
      scim:
        tokens:
          scopes:
            - get:users
            - post:users
            - patch:users
          default_expiry: 86400
          max_allowed_expiry: 2592000
    domain_aliases_config:
      domain_verification: required
    cross_app_access_resource_app:
      status:
        default_value: 'enabled'
        allowed_values:
          - enabled
          - disabled
    strategy_overrides:
      samlp:
        enabled_features:
          - universal_logout
      oidc:
        enabled_features:
          - scim
          - universal_logout
      google-apps:
        provisioning:
          google_workspace:
            sync_users: true
  - name: 'Basic Connection Profile'
    organization:
      show_as_button: 'optional'
      assign_membership_on_login: 'optional'
    enabled_features:
      - scim
```

### Directory Example

File: `./connection-profiles/Enterprise SSO Profile.json`

```json
{
  "name": "Enterprise SSO Profile",
  "organization": {
    "show_as_button": "required",
    "assign_membership_on_login": "required"
  },
  "connection_name_prefix_template": "org-{organization_name}",
  "enabled_features": ["scim", "universal_logout", "directory_sync"],
  "provisioning": {
    "scim": {
      "tokens": {
        "scopes": ["get:users", "post:users", "patch:users"],
        "default_expiry": 86400,
        "max_allowed_expiry": 2592000
      }
    }
  },
  "domain_aliases_config": {
    "domain_verification": "required"
  },
  "cross_app_access_resource_app": {
    "status": {
      "default_value": "enabled",
      "allowed_values": ["enabled", "disabled"]
    }
  },
  "strategy_overrides": {
    "samlp": {
      "enabled_features": ["universal_logout"]
    },
    "oidc": {
      "enabled_features": ["scim", "universal_logout"]
    }
  }
}
```

### B2B Integration Configuration on Clients

> **Early Access** — requires this feature to be enabled on your tenant.

The `b2b_integration_configuration` object enables Enterprise Connect functionality on a client. It can be set at **creation time** regardless of `app_type`. Once set, it can be updated via deploy as normal.

> **Important:** `b2b_integration_configuration` cannot be added to an **existing** client via PATCH. If you need to add it to a client that was created without it, re-create the client. The deploy-cli will warn and skip the field if this constraint is violated.

The `integration_type` field accepts one of: `custom_auth_server`, `third_party`, `application`.

```yaml
clients:
  - name: 'My B2B Integration Client'
    app_type: 'spa'
    b2b_integration_configuration:
      integration_type: 'custom_auth_server'
```

To clear `b2b_integration_configuration`, set it to `null`:

```yaml
clients:
  - name: 'My B2B Integration Client'
    app_type: 'spa'
    b2b_integration_configuration: null
```

### My Organization Member Management on Clients

> **Early Access** — requires this feature to be enabled on your tenant.

Two boolean fields control member management behaviour for the My Organization API. Both are nested under `my_organization_configuration` on the client object.

| Field                                 | Type    | Default | Description                                                                                                                    |
| ------------------------------------- | ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `enforce_permission_ceiling`          | boolean | `false` | When `true`, limits the permissions that organization admins can assign to members to only those held by the admin themselves. |
| `enforce_self_assignment_restriction` | boolean | `false` | When `true`, prevents organization admins from assigning permissions to themselves.                                            |

**FF gating behaviour:** When the feature flag is off, the API strips both fields from `GET` responses (export produces no fields) and returns `403 UNSUPPORTED_OPERATION` if either field is included in a `PATCH`/`POST` payload — even when set to `false`. The deploy-cli surfaces this error to the user.

**Export behaviour for `false` values:** The API omits these fields from `GET` responses when their value is `false`. As a result, exported YAML will only contain `enforce_permission_ceiling` or `enforce_self_assignment_restriction` when they are `true`. This is expected — a missing field in the export means the value is `false`.

**Omitting a field resets it to `false`:** If you include `my_organization_configuration` in your config but omit one of the enforce fields, the API treats the omitted field as `false` on the next deploy. To preserve an existing `true` value you must explicitly include the field.

```yaml
clients:
  - name: 'My Organization App'
    app_type: 'regular_web'
    my_organization_configuration:
      allowed_strategies:
        - oidc
      connection_deletion_behavior: allow
      enforce_permission_ceiling: true
      enforce_self_assignment_restriction: true
```

To disable the restrictions, either omit the fields or set them explicitly to `false`:

```yaml
clients:
  - name: 'My Organization App'
    app_type: 'regular_web'
    my_organization_configuration:
      allowed_strategies:
        - oidc
      connection_deletion_behavior: allow
      enforce_permission_ceiling: false
      enforce_self_assignment_restriction: false
```

### Express Configuration on Clients

Connection profiles are used in conjunction with the `express_configuration` property on client applications: (In order to use express_configuration app_type should not be 'express_configuration')

```yaml
clients:
  - name: 'My Enterprise App'
    app_type: 'regular_web'
    express_configuration:
      initiate_login_uri_template: 'https://myapp.com/sso/start?org={organization_name}&conn={connection_name}'
      user_attribute_profile_id: 'My User Attribute Profile'
      connection_profile_id: 'Enterprise SSO Profile' # Reference to connection profile
      enable_client: true
      enable_organization: true
      okta_oin_client_id: 'My Okta OIN Client'
      admin_login_domain: 'login.myapp.com'
      okta_oin_listing_url: 'https://www.okta.com/integrations/my-app/' # OIN catalog listing URL
      linked_clients:
        - client_id: 'client_id_of_mobile_app'
```

**Note**: `okta_oin_listing_url` must be an `https` URL on an `okta.com` domain with no query string or fragment. If it is omitted from `express_configuration`, any existing value is cleared on deploy. The property is only accepted when the feature is enabled on the tenant; otherwise the Management API rejects the whole client create or update, not just this field.

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2/self-service-profiles/get-self-service-profiles).

## Organization Templates

> **Early Access** — requires Organization Templates to be enabled on the tenant. The M2M application used by the deploy CLI requires the `read:organization_templates`, `create:organization_templates` and `update:organization_templates` scopes, plus `delete:organization_templates` to delete templates. Without the read scope, organization templates are skipped on export.

Organization templates define the My Organization settings shared by the organizations that use them. Organizations use their [explicitly assigned template](#organization-template-organization_template), or the tenant's default template (`is_default: true`) when none is assigned. Templates are matched by `name`.

| Field                                 | Required on create | Description                                                                                                                                        |
| ------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                | yes                | Template name.                                                                                                                                     |
| `organization_deletion_behavior`      | yes                | `allow` or `allow_if_empty`.                                                                                                                       |
| `enforce_permission_ceiling`          | yes                | Enforce the permission ceiling for organizations using this template.                                                                              |
| `enforce_self_assignment_restriction` | yes                | Enforce self-assignment restrictions for organizations using this template.                                                                        |
| `is_default`                          | no                 | Whether this is the tenant's default template. Only one template can be the default; setting it on one template clears it on the previous default. |
| `connection_deletion_behavior`        | no                 | `allow` (default) or `allow_if_empty`.                                                                                                             |
| `connection_profile_id`               | no                 | **Name** of a [connection profile](#connection-profiles). `null` removes it.                                                                       |
| `user_attribute_profile_id`           | no                 | **Name** of a user attribute profile. `null` removes it.                                                                                           |
| `invitation_landing_client_id`        | no                 | **Name** of the client used for the invitation landing page. `null` removes it.                                                                    |
| `allowed_strategies`                  | no                 | Allowed enterprise strategies: `adfs`, `google-apps`, `oidc`, `okta`, `pingfederate`, `samlp`, `waad`.                                             |
| `admin_roles_assignment`              | no                 | **Names** of tenant roles assigned to the user who creates an organization.                                                                        |
| `use_for_organization_discovery`      | no                 | `{ default_value, allowed_values }` of booleans. `default_value` must be in `allowed_values` when `allowed_values` is not empty.                   |
| `third_party_client_access`           | no                 | `{ default_value, allowed_values }` of `block` / `allow`. `default_value` must be in `allowed_values`.                                             |

References to connection profiles, user attribute profiles, clients and roles are exported by **name** and resolved back to IDs on deploy, so the same config works across tenants. Values that do not match a name on the target tenant are sent unchanged, so raw IDs also work.

Updates are merged into the existing template: a field you omit keeps its current value. To remove `connection_profile_id`, `user_attribute_profile_id` or `invitation_landing_client_id`, set it to `null`.

`role_visibility_policy` is not supported yet. It is gated separately on the tenant and is not yet in the Management API SDK.

### Deleting templates

Templates that exist on the tenant but not in your config are deleted when `AUTH0_ALLOW_DELETE` is `true`. Otherwise they are reported in a warning.

The Management API does not allow deleting the default template or a template that is still assigned to an organization. Deletes run after organizations are processed, so in a single deploy you can set another template as the default, reassign or unassign its organizations (`organization_template`), and remove the old template. A template that is still the default or still assigned after that is skipped with a warning naming the blocking organizations.

> **Note:** A tenant can have at most 100 templates.

### YAML Example

```yaml
# Contents of ./tenant.yaml
organizationTemplates:
  - name: 'Enterprise Template'
    is_default: true
    organization_deletion_behavior: allow_if_empty
    connection_deletion_behavior: allow_if_empty
    enforce_permission_ceiling: true
    enforce_self_assignment_restriction: true
    connection_profile_id: 'Enterprise SSO Profile'
    user_attribute_profile_id: 'My User Attribute Profile'
    invitation_landing_client_id: 'My App'
    allowed_strategies:
      - okta
      - samlp
    admin_roles_assignment:
      - 'Org Admin'
    use_for_organization_discovery:
      default_value: false
      allowed_values:
        - false
        - true
    third_party_client_access:
      default_value: block
      allowed_values:
        - block
```

### Directory Example

File: `./organization-templates/Enterprise Template.json`

```json
{
  "name": "Enterprise Template",
  "is_default": true,
  "organization_deletion_behavior": "allow_if_empty",
  "connection_deletion_behavior": "allow_if_empty",
  "enforce_permission_ceiling": true,
  "enforce_self_assignment_restriction": true,
  "connection_profile_id": "Enterprise SSO Profile",
  "user_attribute_profile_id": "My User Attribute Profile",
  "invitation_landing_client_id": "My App",
  "allowed_strategies": ["okta", "samlp"],
  "admin_roles_assignment": ["Org Admin"],
  "use_for_organization_discovery": {
    "default_value": false,
    "allowed_values": [false, true]
  },
  "third_party_client_access": {
    "default_value": "block",
    "allowed_values": ["block"]
  }
}
```

## Self-Service Profiles

Self-Service Profiles enable organizations to configure self-service SSO flows for their users. These profiles define the user attributes to collect, branding customization, and which identity provider strategies are allowed during the self-service setup process.

**Note**: You cannot specify both `user_attribute_profile_id` and `user_attributes` in the same profile. Use `user_attribute_profile_id` to reference an existing User Attribute Profile, or define `user_attributes` inline.

### YAML Example

```yaml
# Contents of ./tenant.yaml
selfServiceProfiles:
  - name: 'Enterprise SSO Profile'
    description: 'Self-service SSO for enterprise customers'
    allowed_strategies:
      - oidc
      - samlp
      - okta
    user_attributes:
      - name: email
        description: Email of the User
        is_optional: false
      - name: name
        description: Name of the User
        is_optional: true
    branding:
      logo_url: 'https://example.com/logo.png'
      colors:
        primary: '#19aecc'
    customText:
      en:
        get-started:
          introduction: 'Welcome! With <p>only a few steps</p> you will be able to setup your new connection.'

  - name: 'Simple SSO Profile'
    description: 'Basic SSO profile'
    user_attribute_profile_id: 'My User Attribute Profile'
    allowed_strategies:
      - google-apps
      - adfs
```

### Directory Example

```
Folder structure when in directory mode.

./self-service-profiles/
    ./Enterprise SSO Profile.json
    ./Simple SSO Profile.json
```

Contents of `Enterprise SSO Profile.json`:

```json
{
  "name": "Enterprise SSO Profile",
  "description": "Self-service SSO for enterprise customers",
  "allowed_strategies": ["oidc", "samlp", "okta"],
  "user_attributes": [
    {
      "name": "email",
      "description": "Email of the User",
      "is_optional": false
    },
    {
      "name": "name",
      "description": "Name of the User",
      "is_optional": true
    }
  ],
  "branding": {
    "logo_url": "https://example.com/logo.png",
    "colors": {
      "primary": "#19aecc"
    }
  },
  "customText": {
    "en": {
      "get-started": {
        "introduction": "Welcome! With <p>only a few steps</p> you will be able to setup your new connection."
      }
    }
  }
}
```

Contents of `Simple SSO Profile.json`:

```json
{
  "name": "Simple SSO Profile",
  "description": "Basic SSO profile",
  "user_attribute_profile_id": "My User Attribute Profile",
  "allowed_strategies": ["google-apps", "adfs"]
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2).

## Risk Assessments

Risk assessments configuration allows you to enable or disable risk assessment features for your tenant.

> **Entitlement required:** Risk assessments are part of [Adaptive MFA](https://auth0.com/docs/secure/multi-factor-authentication/adaptive-mfa), which requires an Enterprise add-on. On tenants without this entitlement, export and deploy of `riskAssessment` will be skipped with a warning.

- `settings.enabled`: toggles the feature true/flase (required)
- `new_device.remember_for` (optional): days to remember devices

### YAML Example

```yaml
# Contents of ./tenant.yaml
riskAssessment:
  settings:
    enabled: true
  new_device:
    remember_for: 30
```

### Directory Example

Folder: `./risk-assessment/`

File: `./risk-assessment/settings.json`

```json
{
  "settings": {
    "enabled": true
  },
  "new_device": {
    "remember_for": 30
  }
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2#!/Risk_Assessments/get_settings).

## Action Modules

Action modules are reusable code modules that can be shared across multiple Auth0 actions. They allow you to create common utility functions, helpers, and libraries that can be imported and used by any action in your tenant.

### YAML Example

```yaml
# Contents of ./tenant.yaml
actionModules:
  - name: auth-helper
    code: ./action-modules/auth-helper/code.js
    dependencies:
      - name: axios
        version: 1.6.0
      - name: jsonwebtoken
        version: 9.0.0
    secrets:
      - name: JWT_SECRET
        value: ##JWT_SECRET##

  - name: notification-helper
    code: ./action-modules/notification-helper/code.js
    dependencies:
      - name: uuid
        version: 9.0.0
    secrets: []
```

Folder structure when in YAML mode:

```
./action-modules/
    /auth-helper/
        /code.js
    /notification-helper/
        /code.js
./tenant.yaml
```

### Directory Example

Folder structure when in directory mode:

```
./action-modules/
    ./auth-helper.json
    ./auth-helper/
        ./code.js
    ./notification-helper.json
    ./notification-helper/
        ./code.js
```

Contents of `auth-helper.json`:

```json
{
  "name": "auth-helper",
  "code": "./action-modules/auth-helper/code.js",
  "dependencies": [
    {
      "name": "axios",
      "version": "1.6.0"
    },
    {
      "name": "jsonwebtoken",
      "version": "9.0.0"
    }
  ],
  "secrets": [
    {
      "name": "JWT_SECRET",
      "value": "##JWT_SECRET##"
    }
  ]
}
```

Contents of `auth-helper/code.js`:

```javascript
const jwt = require('jsonwebtoken');
const axios = require('axios');

/**
 * Auth Helper Module
 * Provides JWT validation and token refresh utilities
 */
module.exports = {
  async validateToken(token) {
    const secret = actions.secrets.JWT_SECRET;
    try {
      return jwt.verify(token, secret);
    } catch (error) {
      throw new Error('Invalid token: ' + error.message);
    }
  },

  async fetchUserData(userId) {
    const response = await axios.get(`https://api.example.com/users/${userId}`);
    return response.data;
  },
};
```

### Using Action Modules in Actions

Actions can reference action modules in their configuration:

**YAML Example:**

```yaml
actions:
  - name: send-phone-message
    code: ./actions/send-phone-message/code.js
    supported_triggers:
      - id: send-phone-message
        version: v1
    modules:
      - module_name: notification-helper
        module_version_number: 1
```

**Directory Example:**

Contents of `actions/send-phone-message.json`:

```json
{
  "name": "send-phone-message",
  "code": "./actions/send-phone-message/code.js",
  "supported_triggers": [
    {
      "id": "send-phone-message",
      "version": "v1"
    }
  ],
  "modules": [
    {
      "module_name": "notification-helper",
      "module_version_number": 1
    }
  ]
}
```

The action can then import and use the module in its code:

```javascript
const notificationHelper = require('actions:notification-helper');

exports.onExecuteSendPhoneMessage = async (event) => {
  const message = notificationHelper.formatMessage(
    event.user.phone_number,
    'Your verification code'
  );
};
```

## Supplemental Signals

Supplemental signals configuration allows you to enable third-party integrations for enhanced security and risk assessment.

- `akamai_enabled` (boolean): Enable processing of incoming Akamai headers for supplemental security signals

### YAML Example

```yaml
# Contents of ./tenant.yaml
supplementalSignals:
  akamai_enabled: true
```

### Directory Example

Folder: `./supplemental-signals.json`

```json
{
  "akamai_enabled": true
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2#!/Supplemental_Signals).

## Event Streams

Event Streams allow you to subscribe to Auth0 tenant events and forward them to external destinations (webhook, AWS EventBridge, or an Auth0 Action).

### Schema Properties

- `name` (string, required): Display name for the event stream.
- `status` (string): `enabled` or `disabled`.
- `subscriptions` (array): List of event types to subscribe to. Each entry has an `event_type` string (e.g. `user.created`, `organization.member.added`). If omitted, no events are forwarded.
- `destination` (object, required): Destination configuration.
  - `type` (string): `webhook`, `eventbridge`, or `action`.
  - `configuration` (object): Destination-specific settings.

#### Webhook destination

```json
{
  "type": "webhook",
  "configuration": {
    "webhook_endpoint": "https://example.com/events",
    "webhook_authorization": {
      "method": "bearer"
    }
  }
}
```

Supported `webhook_authorization` methods: `basic` (username only returned), `bearer`, `custom_header`. Secrets are masked on export unless `AUTH0_EXPORT_SECRETS: true`.

#### AWS EventBridge destination

```json
{
  "type": "eventbridge",
  "configuration": {
    "aws_account_id": "123456789012",
    "aws_region": "us-east-1"
  }
}
```

Note: EventBridge streams cannot have their `destination` updated after creation. Only `name`, `subscriptions`, and `status` can be patched.

#### Action destination

```json
{
  "type": "action",
  "configuration": {
    "action_id": "act_abc123"
  }
}
```

Note: like EventBridge, Action streams cannot have their `destination` updated after creation. Only `name`, `subscriptions`, and `status` can be patched — the `destination` is stripped from update payloads (an info message is logged when this happens).

### YAML Example

```yaml
# Contents of ./tenant.yaml
eventStreams:
  - name: My Webhook Stream
    status: enabled
    subscriptions:
      - event_type: user.created
      - event_type: user.deleted
    destination:
      type: webhook
      configuration:
        webhook_endpoint: https://example.com/events
        webhook_authorization:
          method: bearer
```

### Directory Example

Folder: `./event-streams/`

Each event stream is stored as a separate JSON file named after the stream (e.g. `my-webhook-stream.json`):

```json
{
  "name": "My Webhook Stream",
  "status": "enabled",
  "subscriptions": [{ "event_type": "user.created" }],
  "destination": {
    "type": "webhook",
    "configuration": {
      "webhook_endpoint": "https://example.com/events",
      "webhook_authorization": {
        "method": "bearer"
      }
    }
  }
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2/event-streams/get-event-streams).

## Metric Streams

Metric Streams forward tenant metrics to an external monitoring destination (Datadog, any OTLP endpoint, or AWS CloudWatch). This feature is in Early Access and requires the Metric Streams feature to be enabled on the tenant; when it is not enabled, metric streams are skipped on export and import.

### Schema Properties

- `name` (string, required): Name of the metric stream. Used to match metric streams between the configuration and the tenant.
- `status` (string): `enabled` or `disabled`. Defaults to `enabled` on create.
- `subscriptions` (array, required): Metric types to forward. Each entry has a `metric_type` string (currently `auth0.api_request.count`).
- `destination` (object, required): Destination configuration.
  - `type` (string): `datadog`, `otlp`, or `cloudwatch`.
  - `configuration` (object): Destination-specific settings. Every destination requires an `api_key`.

| Destination  | Configuration                                                                                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `datadog`    | `site`, `api_key`                                                                                                                             |
| `otlp`       | `endpoint`, `api_key`, and optionally `protocol` (`http`, `grpc`), `auth_type` (`bearer`, `api_key`, `basic`), `auth_header_name`, `provider` |
| `cloudwatch` | `region` (AWS commercial regions only), `api_key`                                                                                             |

The API never returns `api_key`, so it is exported as a keyword placeholder named after the destination type (`##METRIC_STREAM_DATADOG_API_KEY##`, `##METRIC_STREAM_OTLP_API_KEY##` or `##METRIC_STREAM_CLOUDWATCH_API_KEY##`). Define it in `AUTH0_KEYWORD_REPLACE_MAPPINGS` to create a metric stream. The API validates the destination when the metric stream is created, so the key must be valid.

Note: a metric stream's `destination` cannot be changed after creation. Only `name`, `status`, and `subscriptions` are updated; the `destination` is stripped from update payloads, and a warning is logged when it differs from the tenant. To change a destination, delete and recreate the metric stream.

### YAML Example

```yaml
# Contents of ./tenant.yaml
metricStreams:
  - name: My OTLP Metric Stream
    status: enabled
    subscriptions:
      - metric_type: auth0.api_request.count
    destination:
      type: otlp
      configuration:
        endpoint: https://otlp.nr-data.net:4318
        protocol: http
        auth_type: api_key
        auth_header_name: api-key
        provider: new_relic
        api_key: '##METRIC_STREAM_OTLP_API_KEY##'
```

### Directory Example

Folder: `./metric-streams/`

Each metric stream is stored as a separate JSON file named after the stream (e.g. `My Datadog Metric Stream.json`):

```json
{
  "name": "My Datadog Metric Stream",
  "status": "enabled",
  "subscriptions": [{ "metric_type": "auth0.api_request.count" }],
  "destination": {
    "type": "datadog",
    "configuration": {
      "site": "datadoghq.com",
      "api_key": "##METRIC_STREAM_DATADOG_API_KEY##"
    }
  }
}
```

## Rate Limit Policies

Rate Limit Policies allow you to control the rate at which clients can make authentication requests to the OAuth authentication API. Each policy targets a specific consumer selector (e.g. a specific client, all third-party clients, or a default fallback) and defines the action to take when the limit is exceeded.

### Schema Properties

| Property                     | Type     | Required                                | Description                                                                                                                                                                                                                                                      |
| ---------------------------- | -------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resource`                   | `string` | Yes                                     | The API protected by the policy. Currently only `oauth_authentication_api` is supported.                                                                                                                                                                         |
| `consumer`                   | `string` | Yes                                     | The consumer type. Currently only `client` is supported.                                                                                                                                                                                                         |
| `consumer_selector`          | `string` | Yes                                     | Identifies the target within the consumer. Supported values: `client_id:<client_id>` to target a specific client, `cimd_clients` for all CIMD clients, `third_party_clients` for all third-party clients, or `default` as a fallback for any unmatched consumer. |
| `configuration.action`       | `string` | Yes                                     | The action to take when the rate limit is exceeded. One of: `allow`, `block`, `log`, `redirect`.                                                                                                                                                                 |
| `configuration.limit`        | `number` | Required for `block`, `log`, `redirect` | Maximum number of requests allowed in a refresh window.                                                                                                                                                                                                          |
| `configuration.redirect_uri` | `string` | Required for `redirect`                 | The HTTPS URI to redirect to when the rate limit is exceeded.                                                                                                                                                                                                    |

### YAML Example

```yaml
# Contents of ./tenant.yaml
rateLimitPolicies:
  - resource: oauth_authentication_api
    consumer: client
    consumer_selector: default
    configuration:
      action: block
      limit: 100

  - resource: oauth_authentication_api
    consumer: client
    consumer_selector: third_party_clients
    configuration:
      action: log
      limit: 50

  - resource: oauth_authentication_api
    consumer: client
    consumer_selector: client_id:some-client-id
    configuration:
      action: redirect
      limit: 10
      redirect_uri: https://example.com/rate-limited
```

### Directory Example

Folder: `./rate-limit-policies/`

Each rate limit policy is stored as a separate JSON file named after its `consumer_selector` (e.g. `default.json`):

```json
{
  "resource": "oauth_authentication_api",
  "consumer": "client",
  "consumer_selector": "default",
  "configuration": {
    "action": "block",
    "limit": 100
  }
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2/rate-limit-policies/get-rate-limit-policies).

## Client Profiles

Client Profiles (Application Profiles) define a runtime policy that Auth0 applies to dynamically registered clients that match the profile's `apply_policy`. Currently the only supported match is Client ID Metadata Document (CIMD) clients registered by the client itself. Each `client_configuration` setting takes a `default_value`; omit a setting to keep the client's own value.

> ⚠️ **NOTE:** Client Profiles is an Early Access feature. A tenant can have at most one client profile. The Deploy CLI client needs the `read:client_profiles`, `create:client_profiles`, `update:client_profiles` and `delete:client_profiles` scopes. If the feature isn't enabled for the tenant, client profiles are skipped on export.

`client_configuration` is replaced as a whole on update, so always provide the complete configuration.

Client profiles are matched by `name`. Renaming a profile replaces it (delete, then create), which requires `AUTH0_ALLOW_DELETE=true` because of the one-profile limit.

### Schema Properties

| Property                                                 | Type             | Required | Description                                                                                                                                                           |
| -------------------------------------------------------- | ---------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                                   | `string`         | Yes      | Display name of the profile.                                                                                                                                          |
| `description`                                            | `string \| null` | No       | Optional description.                                                                                                                                                 |
| `client_configuration.refresh_token.token_lifetime`      | `object`         | No       | `{ default_value: integer }`: absolute refresh token lifetime in seconds.                                                                                             |
| `client_configuration.refresh_token.idle_token_lifetime` | `object`         | No       | `{ default_value: integer }`: idle refresh token lifetime in seconds.                                                                                                 |
| `client_configuration.refresh_token.leeway`              | `object`         | No       | `{ default_value: integer }`: grace period in seconds for refresh token rotation overlap.                                                                             |
| `client_configuration.organization_usage`                | `object`         | No       | `{ default_value: "deny" \| "allow" \| "require" }`: whether clients may use organizations.                                                                           |
| `client_configuration.organization_require_behavior`     | `object`         | No       | `{ default_value: "no_prompt" \| "pre_login_prompt" \| "post_login_prompt" }`: organization prompt behavior.                                                          |
| `client_configuration.organization_discovery_methods`    | `object`         | No       | `{ default_value: ("email" \| "organization_name")[] }`: how the organization is discovered. Only allowed when `organization_require_behavior` is `pre_login_prompt`. |
| `client_configuration.require_proof_of_possession`       | `object`         | No       | `{ default_value: boolean }`: when `true`, governed clients must provide a DPoP proof.                                                                                |
| `client_configuration.oidc_support`                      | `object`         | No       | `{ default_value: {...} }`: OIDC support for governed clients. See [Clients (OIDC support)](#clients-oidc-support).                                                   |
| `apply_policy.external_metadata_type`                    | `string`         | Yes      | Registration type to match. Currently only `cimd`.                                                                                                                    |
| `apply_policy.external_metadata_created_by`              | `string`         | Yes      | How the client was registered. Currently only `client`.                                                                                                               |

### YAML Example

```yaml
# Contents of ./tenant.yaml
clientProfiles:
  - name: CIMD Client Profile
    description: Runtime policy for CIMD clients
    client_configuration:
      refresh_token:
        token_lifetime:
          default_value: 2592000
        idle_token_lifetime:
          default_value: 1296000
        leeway:
          default_value: 0
      organization_usage:
        default_value: allow
      organization_require_behavior:
        default_value: pre_login_prompt
      organization_discovery_methods:
        default_value:
          - email
          - organization_name
      require_proof_of_possession:
        default_value: true
      oidc_support:
        default_value:
          is_allowed: true
          allowed_scopes:
            - profile
            - email
    apply_policy:
      external_metadata_type: cimd
      external_metadata_created_by: client
```

### Directory Example

Folder: `./client-profiles/`

Each client profile is stored as a separate JSON file named after its `name` (e.g. `CIMD Client Profile.json`):

```json
{
  "name": "CIMD Client Profile",
  "description": "Runtime policy for CIMD clients",
  "client_configuration": {
    "refresh_token": {
      "token_lifetime": { "default_value": 2592000 },
      "idle_token_lifetime": { "default_value": 1296000 },
      "leeway": { "default_value": 0 }
    },
    "organization_usage": { "default_value": "allow" },
    "organization_require_behavior": { "default_value": "pre_login_prompt" },
    "organization_discovery_methods": { "default_value": ["email", "organization_name"] },
    "require_proof_of_possession": { "default_value": true },
    "oidc_support": {
      "default_value": { "is_allowed": true, "allowed_scopes": ["profile", "email"] }
    }
  },
  "apply_policy": {
    "external_metadata_type": "cimd",
    "external_metadata_created_by": "client"
  }
}
```

## Agents

Agents are first-class principals that represent an AI agent on the tenant. An agent can be linked to one or more machine-to-machine clients; a client can be linked to only one agent at a time.

> ⚠️ **NOTE:** Agents is a Limited Early Access feature. The Deploy CLI client needs the `read:agents`, `create:agents`, `update:agents` and `delete:agents` scopes, plus `update:clients` to manage client links. If the feature isn't enabled for the tenant, agents are skipped on export, an empty `agents: []` list is ignored, and an import that configures agents fails.

Agents are matched by `name`. Agent names are not unique on the tenant: if several agents share a name, an import that configures that name fails until they are renamed, and directory exports number their file names (for example `my-agent-1.json`). Directory exports also remove files of agents that no longer exist on the tenant. Linked clients are referenced by client `name` and are processed after clients, so a client created in the same import can be linked.

- Omit `clients` to leave an agent's links untouched. Removing a client from the list (or `clients: []`) unlinks it only when `AUTH0_ALLOW_DELETE=true`; otherwise the CLI warns and keeps the link. Moving a client to another agent is not a removal.
- Clients follow the same rules as the clients handler: clients in `AUTH0_EXCLUDED_CLIENTS`, third-party clients with `AUTH0_EXCLUDE_THIRD_PARTY_CLIENTS`, and dynamic CIMD clients are never linked, unlinked or exported in `clients`. A client name must match exactly one client on the tenant.
- The client the Deploy CLI authenticates with (`AUTH0_CLIENT_ID`) is never linked or unlinked, the same way the clients handler never modifies it. The CLI warns and skips the change.
- Renaming an agent creates a new agent; the old one is only deleted with `AUTH0_ALLOW_DELETE=true`. `external_agent_id` must be unique, so keeping it on a renamed agent fails while the old agent still exists.
- Set links on the agent, not on the client: `agent_id` in a client's configuration is ignored with a warning, and is not exported.
- `external_agent_id` can only be set when the agent is created. Changing it on an existing agent fails the import and the dry run.
- `metadata` is replaced as a whole on update, so always provide the complete object.
- Deleting an agent keeps its linked clients. Before deleting an agent (with `AUTH0_ALLOW_DELETE=true`), the Deploy CLI unlinks its clients so none of them is left pointing at the deleted agent. If the delete then fails, the clients are linked back to the agent.

### Schema Properties

| Property            | Type       | Required | Description                                                                               |
| ------------------- | ---------- | -------- | ----------------------------------------------------------------------------------------- |
| `name`              | `string`   | Yes      | Display name of the agent (1–255 characters). Avoid PII, it may appear in logs.           |
| `clients`           | `string[]` | No       | Names of the clients linked to the agent.                                                 |
| `external_agent_id` | `string`   | No       | Customer-supplied identifier used in tokens and logs instead of the generated `agent_id`. |
| `metadata`          | `object`   | No       | Free-form JSON (up to 10 KB). Avoid PII, it may appear in logs.                           |

### YAML Example

```yaml
# Contents of ./tenant.yaml
agents:
  - name: 'Support Agent'
    clients:
      - 'My M2M'
    external_agent_id: 'support-agent'
    metadata:
      team: 'support'
```

### Directory Example

Folder: `./agents/`

Each agent is stored as a separate JSON file named after its `name` (e.g. `Support Agent.json`):

```json
{
  "name": "Support Agent",
  "clients": ["My M2M"],
  "external_agent_id": "support-agent",
  "metadata": {
    "team": "support"
  }
}
```

## Client Credentials (Private Key JWT / mTLS)

The Deploy CLI supports managing client authentication credentials for Private Key JWT and mTLS. Credentials are child resources of clients, managed via the `/clients/{id}/credentials` API.

### How it works

**Export**: `client_authentication_methods` is exported with credential stubs containing only `name` and `credential_type`. The `pem` field is never exported — Auth0 does not return it after creation. If no named credentials exist for a client, `client_authentication_methods` is omitted entirely from the export.

**Deploy**: Credential reconciliation only activates when at least one credential in the config contains a `pem` field. This means a plain export→deploy will never delete existing credentials — `pem` is the explicit opt-in signal.

- Creates credentials present in config but missing in Auth0
- Deletes credentials removed from config (requires `AUTH0_ALLOW_DELETE=true`)
- Creates always run before deletes — Auth0 allows max 2 credentials per client, so both exist simultaneously during the rotation window
- Re-wires `client_authentication_methods` with resolved credential IDs after reconciliation
- If `client_authentication_methods` is **absent** from the client config entirely, it is treated as intentional deletion — all existing credentials are removed (requires `AUTH0_ALLOW_DELETE=true`)

### Supported credential types

| `credential_type` | Auth method key               | Use case                          |
| ----------------- | ----------------------------- | --------------------------------- |
| `public_key`      | `private_key_jwt`             | Private Key JWT                   |
| `x509_cert`       | `self_signed_tls_client_auth` | mTLS (self-signed cert)           |
| `cert_subject_dn` | `tls_client_auth`             | mTLS (CA-signed cert, subject DN) |

### Optional credential fields

Beyond `name`, `credential_type`, and `pem`, the following optional fields are forwarded to Auth0 when a `public_key` (`private_key_jwt`) credential is created (see the [Management API docs](https://auth0.com/docs/api/management/v2/clients/post-credentials)):

| Field                    | Notes                                                                        |
| ------------------------ | ---------------------------------------------------------------------------- |
| `kid`                    | Key ID. If omitted, Auth0 auto-generates one. Format: `[0-9a-zA-Z-_]{10,64}` |
| `alg`                    | Signing algorithm: `RS256`, `RS384`, or `PS256`                              |
| `expires_at`             | ISO 8601 expiry. If omitted, the credential never expires                    |
| `parse_expiry_from_cert` | Parse the expiry from the X509 certificate supplied in `pem`                 |

> **Note:** These fields are honored **only when the credential is created** (matching is by `name`). Changing a field such as `kid` on an existing credential with the same `name` is a no-op — rotate by adding a new credential under a new `name` and removing the old one. `kid` is not exported (Auth0 returns only `name` and `credential_type` on read).

### Workflow

To add or rotate a credential:

1. Generate a key pair:

   ```bash
   openssl genrsa -out private.key 2048
   openssl rsa -in private.key -pubout -out public.pem
   ```

2. Add the credential to your client config with the public key `pem`:

   ```yaml
   clients:
     - name: My API Client
       client_authentication_methods:
         private_key_jwt:
           credentials:
             - name: my-key-v2
               credential_type: public_key
               kid: my-custom-kid # optional; auto-generated if omitted
               alg: RS256 # optional
               pem: |
                 -----BEGIN PUBLIC KEY-----
                 MIIBIjANBgkq...
                 -----END PUBLIC KEY-----
   ```

3. Deploy — the credential is created in Auth0 and `client_authentication_methods` is updated.

4. To rotate: add the new key alongside the old one (both exist simultaneously), then remove the old one in a subsequent deploy.

### Export shape (name and credential_type only)

```yaml
clients:
  - name: My API Client
    client_authentication_methods:
      private_key_jwt:
        credentials:
          - name: my-key-v2
            credential_type: public_key
```

If no credentials exist for the client, `client_authentication_methods` is omitted entirely — not exported as an empty object.

### Directory Example

```
./clients/
    ./My API Client.json
```

Contents of `My API Client.json` (deploy-time, with pem):

```json
{
  "name": "My API Client",
  "client_authentication_methods": {
    "private_key_jwt": {
      "credentials": [
        {
          "name": "my-key-v2",
          "credential_type": "public_key",
          "pem": "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkq...\n-----END PUBLIC KEY-----\n"
        }
      ]
    }
  }
}
```

> **Note:** The `pem` field must be supplied manually from your key generation step. Never commit private keys — only the public key PEM goes in the config.

## Token Vault Privileged Access

> **Early Access:** `token_vault_privileged_access` requires this feature to be enabled on the tenant, and writes additionally require the `create:client_token_vault_privileged_access` / `update:client_token_vault_privileged_access` scopes. This field is export-only in the Deploy CLI (see below), so these requirements affect only manual configuration on the tenant, not the CLI.

The Deploy CLI exports the `token_vault_privileged_access` property on clients, which hardens a privileged Token Vault worker by restricting the caller IPs, connections, and scopes it may use at runtime.

> **Export-only field:** `token_vault_privileged_access` is exported for visibility but **is not deployed** by the Deploy CLI — it is stripped from create/update payloads. The Management API requires a `credentials` array (tenant-specific credential `id` references) whenever the object is sent, and those ids are never persisted by the CLI because they are not portable across tenants. Sending the object without them fails validation, and sending exported ids would re-send stale references on a cross-tenant deploy. Manage `token_vault_privileged_access` directly on the tenant.

| Field          | Type             | Description                                                                                                                |
| -------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ip_allowlist` | array of strings | IPv4/IPv6 addresses or CIDR ranges permitted to call token exchange on behalf of this client.                              |
| `grants`       | array of objects | Connection/scope pin objects. Each has a `connection` (name) and `scopes` (array). Max 5 connections; max 20 scopes total. |

Exported shape (`credentials` is stripped; `ip_allowlist` and `grants` are kept for visibility):

```yaml
clients:
  - name: My Token Vault Privileged App
    app_type: non_interactive
    token_vault_privileged_access:
      ip_allowlist:
        - '192.168.1.0/24'
        - '10.0.0.1'
      grants:
        - connection: google-oauth2
          scopes:
            - 'https://www.googleapis.com/auth/calendar.readonly'
        - connection: slack
          scopes:
            - 'chat:write'
            - 'channels:read'
```

## Flow Vault Connections

`account_name` and `ready` are read-only. The Management API derives them from the connection and does not accept them on create or update, so the Deploy CLI does not export them. If they are present in a file (for example from an older export), they are ignored on import, so keyword mappings applied to them have no effect.

`setup` holds credentials, so it does not appear in exports. Add it to the connection by hand. [Keyword replacement](./keyword-replacement.md) works in it in both formats: `##KEY##` for a string value, or a quoted `'@@KEY@@'` to substitute the whole object (the mapping value is then a JSON object).

```yaml
flowVaultConnections:
  - name: My HTTP Connection
    app_id: HTTP
    setup:
      type: BEARER
      token: '##HTTP_BEARER_TOKEN##'
  # or the whole object: setup: '@@HTTP_SETUP@@'
```

In directory format, put the same fields in `flow-vault-connections/<name>.json`. A whole-object token must be a quoted string there too (`"setup": "@@HTTP_SETUP@@"`).

```json
{
  "name": "My HTTP Connection",
  "app_id": "HTTP",
  "setup": { "type": "BEARER", "token": "##HTTP_BEARER_TOKEN##" }
}
```

Because `setup` is never exported, running an export over the same files removes it. Keep it in version control or re-add it afterwards.

Because the Management API never returns `setup`, a connection that includes it always shows as an UPDATE in `--dry-run`. That matches a real import, which always sends `setup`. To hide it from the preview, set [`AUTH0_IGNORE_DRY_RUN_FIELDS`](./configuring-the-deploy-cli.md#auth0_ignore_dry_run_fields) to `{ "flowVaultConnections": ["setup"] }`.

## MFA Advanced Factor Configuration

The Deploy CLI manages the MFA (Guardian) advanced factor settings through three separate resources. Each is a single object rather than a set, so it cannot be deleted; an empty or omitted value is skipped rather than treated as a deletion. If the feature is unavailable on the tenant, the resource is skipped gracefully.

- `guardianPhoneFactorSettings`: one-time password settings for the phone factor.
  - `otp_length` (number): number of digits in the OTP code.
  - `otp_expiration_time` (number): OTP validity window, in seconds.
- `guardianEmailFactorSettings`: one-time password settings for the email factor, with the same fields as the phone factor.
- `guardianSettings`: MFA session and "Remember Me" behavior.
  - `display_remember_me_checkbox` (boolean): whether to show the "Remember Me" checkbox on the MFA prompt in Universal Login.
  - `remember_me_default_value` (boolean): default state of that checkbox.
  - `mfa_session_inactivity_timeout` (number): inactivity duration, in seconds, after which the user is prompted for MFA. Cannot exceed the overall timeout.
  - `mfa_session_overall_timeout` (number): maximum duration, in seconds, after which the user is prompted for MFA regardless of activity.

### YAML Example

```yaml
# Contents of ./tenant.yaml
guardianPhoneFactorSettings:
  otp_length: 6
  otp_expiration_time: 300
guardianEmailFactorSettings:
  otp_length: 6
  otp_expiration_time: 300
guardianSettings:
  display_remember_me_checkbox: true
  remember_me_default_value: false
  mfa_session_inactivity_timeout: 604800
  mfa_session_overall_timeout: 2592000
```

### Directory Example

Each resource is a JSON file inside the `guardian` folder:

```json
// Contents of ./guardian/phoneFactorSettings.json
{
  "otp_length": 6,
  "otp_expiration_time": 300
}
```

```json
// Contents of ./guardian/emailFactorSettings.json
{
  "otp_length": 6,
  "otp_expiration_time": 300
}
```

```json
// Contents of ./guardian/settings.json
{
  "display_remember_me_checkbox": true,
  "remember_me_default_value": false,
  "mfa_session_inactivity_timeout": 604800,
  "mfa_session_overall_timeout": 2592000
}
```

For more details, see the [Management API documentation](https://auth0.com/docs/api/management/v2#!/Guardian).

## Feature Flags

> **Early Access.** Feature Flags are part of Auth0's Experiment Center and are only available on tenants entitled to the feature. On tenants without the entitlement the resource is skipped.

Feature Flags define the typed, configurable parameters that experiments vary. Each flag declares a set of parameters; experiment variations later override those parameters.

Notes and guardrails:

- **Only customer-defined flags are managed.** Auth0-managed built-in flags (`type: auth0`, e.g. the passkey enrollment flag) are provisioned automatically on entitled tenants and are excluded from export and from create/update/delete.
- **`status` is managed through updates, not creation.** A flag is always created in `draft`. Transitions (`draft` → `active`, `draft`/`active` → `archived`) are applied on update. Activating a flag requires at least two variations, so a brand-new flag is activated on a later deploy once its variations exist. An archived flag is terminal and immutable: the API rejects edits to its parameters or other fields, so the deploy CLI only re-sends the status for an archived flag, keeping a re-import of a config that still contains it a clean no-op rather than a failure.
- **Archived is terminal.** An archived flag cannot be modified or reactivated.
- `id`, `type`, `created_at` and `updated_at` are read-only and are ignored on create/update.

### Schema Properties

| Property                        | Type     | Required       | Description                                                                                           |
| ------------------------------- | -------- | -------------- | ----------------------------------------------------------------------------------------------------- |
| `name`                          | `string` | Yes            | Human-readable name. Unique per tenant; used as the matching key across tenants.                      |
| `description`                   | `string` | No             | Description of what the flag controls.                                                                |
| `parameters`                    | `object` | Yes            | Map of parameter name to definition. May be empty (`{}`). Each parameter requires `type` and `value`. |
| `parameters.<name>.type`        | `string` | Yes            | One of `string`, `boolean`, `number`, `array`, `object`.                                              |
| `parameters.<name>.value`       | any      | Yes            | Default value; must match the declared `type`.                                                        |
| `parameters.<name>.description` | `string` | No             | Description of the parameter.                                                                         |
| `status`                        | `string` | No             | `draft`, `active`, or `archived`. Not accepted on create (a flag is born `draft`).                    |
| `type`                          | `string` | No (read-only) | `self` (customer-defined) or `auth0` (managed). Set by the API.                                       |

### YAML Example

```yaml
# Contents of ./tenant.yaml
featureFlags:
  - name: checkout-experiment
    description: Controls the checkout experience
    parameters:
      enabled:
        type: boolean
        value: false
      variant_label:
        type: string
        value: control
```

### Directory Example

Folder: `./feature-flags/`

Each feature flag is stored as a separate JSON file named after the flag (e.g. `checkout-experiment.json`):

```json
{
  "name": "checkout-experiment",
  "description": "Controls the checkout experience",
  "parameters": {
    "enabled": { "type": "boolean", "value": false },
    "variant_label": { "type": "string", "value": "control" }
  }
}
```

## Feature Flag Variations

> **Early Access.** Variations belong to the Experiment Center feature flags above and are only available on entitled tenants.

A variation is a named override set on a feature flag. The baseline (control) variation overrides nothing (`overrides: {}`); other variations override one or more of the parent flag's parameters.

Notes and guardrails:

- **Each variation references its parent flag by name** (`feature_flag_name`), not by the tenant-specific id, so configuration is portable. On import the name is resolved to the flag id in the target tenant, so the parent flag must exist first.
- **Names are unique only within a flag.** Two different flags may each have a variation named `control`, but a single flag cannot have two variations with the same name.
- **Overrides must reference parameters that exist on the parent flag**, with matching types. The API rejects unknown or mistyped override keys.
- Variations of Auth0-managed (`type: auth0`) flags are not managed.
- `id`, `feature_flag_id`, `created_at` and `updated_at` are read-only and are ignored on create and update.

### Schema Properties

| Property            | Type     | Required | Description                                                                      |
| ------------------- | -------- | -------- | -------------------------------------------------------------------------------- |
| `feature_flag_name` | `string` | Yes      | Name of the parent feature flag. Resolved to the flag id on import.              |
| `name`              | `string` | Yes      | Variation name. Unique within the parent flag.                                   |
| `description`       | `string` | No       | Description of the variation.                                                    |
| `overrides`         | `object` | Yes      | Parameter overrides. `{}` is the control/baseline. Keys must be flag parameters. |

### YAML Example

```yaml
# Contents of ./tenant.yaml
variations:
  - feature_flag_name: checkout-experiment
    name: control
    overrides: {}
  - feature_flag_name: checkout-experiment
    name: variant-a
    description: Enables the new checkout
    overrides:
      enabled: true
```

### Directory Example

Folder: `./variations/`

Each variation is stored under a per-flag subfolder as `<feature-flag-name>/<variation-name>.json` (e.g. `checkout-experiment/variant-a.json`). A variation name is unique only within its flag, so the subfolder keeps the flag boundary unambiguous:

```json
{
  "feature_flag_name": "checkout-experiment",
  "name": "variant-a",
  "description": "Enables the new checkout",
  "overrides": { "enabled": true }
}
```

## Segments

> **Early Access.** Segments are part of Experiment Center and are only available on entitled tenants.

A segment is a named, reusable audience defined by match rules. Experiments can target a segment to assign a variation to the users it matches.

Notes and guardrails:

- **Only customer-defined segments are managed.** Auth0-managed (`type: auth0`) segments are provisioned automatically and are excluded from export and from create/update/delete.
- **`status` is managed through updates, not creation.** A segment is created `active`. Archiving happens on update and is terminal (an archived segment cannot return to active). An archived segment is also immutable: the API rejects edits to its rules or other fields, so the deploy CLI only re-sends the status for an archived segment, which keeps re-importing a config that still contains it a clean no-op rather than a failure. A segment authored `archived` from the start is created `active` and archived on the next import.
- `rules` is an ordered list; a segment matches if any rule matches. Each rule carries `match` and/or `not_match` conditions.
- `id`, `type`, `created_at` and `updated_at` are read-only and are ignored on create and update.

### Schema Properties

| Property      | Type     | Required       | Description                                                                                                                                                                                                                             |
| ------------- | -------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`        | `string` | Yes            | Human-readable name. Unique per tenant; used as the matching key.                                                                                                                                                                       |
| `description` | `string` | No             | Description of the segment.                                                                                                                                                                                                             |
| `rules`       | `array`  | Yes            | Ordered list of `{ match, not_match }` rule objects. A segment matches if any rule matches. Each condition keys off a known attribute (country, device_type, browser, connection, and so on) whose value is an array of allowed values. |
| `status`      | `string` | No             | `active` or `archived`. Not accepted on create (a segment is born `active`).                                                                                                                                                            |
| `type`        | `string` | No (read-only) | `self` (customer-defined) or `auth0` (managed). Set by the API.                                                                                                                                                                         |

### YAML Example

```yaml
# Contents of ./tenant.yaml
segments:
  - name: us-visitors
    description: Visitors from the US
    rules:
      - match:
          country:
            - US
```

### Directory Example

Folder: `./segments/`

Each segment is stored as a separate JSON file named after the segment (e.g. `us-visitors.json`):

```json
{
  "name": "us-visitors",
  "description": "Visitors from the US",
  "rules": [{ "match": { "country": ["US"] } }]
}
```

## Experiments

> **Early Access.** Experiments are part of Experiment Center and are only available on entitled tenants.

An experiment runs a feature flag against a chosen authentication flow, splitting traffic across the flag's variations (optionally by segment). Experiments are the top of the Experiment Center dependency chain: the feature flag, its variations, and any referenced segments must exist first.

Notes and guardrails:

- **References are by name.** `feature_flag_name`, `allocations[].variation_name`, and `allocations[].segment_name` are resolved to the tenant's ids on import, so configuration is portable. The referenced flag, variations, and segments must exist in the target tenant first.
- **`status` is managed through updates, not creation.** An experiment is created `draft`. Lifecycle transitions (`active`, `paused`, `completed`, `archived`) are applied on update. `draft` is a create-only state and is never sent as a transition. Activating an experiment requires it to be valid, which in turn requires its feature flag to be active (and a flag needs at least two variations to activate). Because a brand-new experiment is created in the same run, reaching `active` on a fresh tenant takes a second import (the first creates it as `draft`, the next transitions it).
- **An activated experiment is configuration-frozen.** Once an experiment leaves `draft` its configuration snapshot is frozen, and the API rejects edits to its allocations, levels, `default_config`, or other fields (it requires cloning the experiment to change them). The deploy CLI therefore only applies `status` transitions to a non-draft experiment and does not attempt to push config or allocation edits, so re-importing an active experiment is a clean no-op rather than a failure. To change an activated experiment's configuration, clone it (via the dashboard or Management API).
- **Allocations.** Exactly one allocation must be the control (`is_control: true`). Percentage-strategy allocations carry a `weight`; segment-strategy allocations carry a `segment_name` and `priority`, with the control acting as the fallback (`is_fallback: true`, no segment).
- **`default_config`** (`tenant` or `flag`) applies only to Auth0-managed flags and is rejected for customer-defined flags.
- `id`, `feature_flag_id`, `is_valid`, `editable_fields`, `current_level`, `started_at`, `ended_at`, the copy-on-activate snapshots, and the per-allocation ids/snapshots are read-only and are not written back on import.

### Schema Properties

| Property              | Type     | Required | Description                                                                                                                           |
| --------------------- | -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                | `string` | Yes      | Human-readable name. Unique per tenant; used as the matching key.                                                                     |
| `feature_flag_name`   | `string` | Yes      | Name of the feature flag this experiment is based on. Resolved to its id on import.                                                   |
| `authentication_flow` | `string` | Yes      | One of `authentication`, `mfa_enrollment`, `mfa_challenge`, `password_reset`, `passkey_enrollment`, `all`.                            |
| `description`         | `string` | No       | Description of the experiment.                                                                                                        |
| `allocation_strategy` | `string` | Yes      | `percentage` or `segment`.                                                                                                            |
| `allocations`         | `array`  | No       | Traffic allocations. Each has `variation_name` and `is_control`, plus `weight` (percentage) or `segment_name` + `priority` (segment). |
| `default_config`      | `string` | No       | `tenant` or `flag`. Auth0-managed flags only.                                                                                         |
| `levels`              | `array`  | No       | Gradual-rollout ramp percentages, a strictly increasing list of integers in [0, 100].                                                 |
| `status`              | `string` | No       | `draft`, `active`, `paused`, `completed`, `archived`. Not accepted on create.                                                         |

### YAML Example

```yaml
# Contents of ./tenant.yaml
experiments:
  - name: checkout-experiment-test
    feature_flag_name: checkout-experiment
    authentication_flow: authentication
    allocation_strategy: percentage
    allocations:
      - variation_name: control
        is_control: true
        weight: 50
      - variation_name: variant-a
        is_control: false
        weight: 50
```

### Directory Example

Folder: `./experiments/`

Each experiment is stored as a separate JSON file named after the experiment (e.g. `checkout-experiment-test.json`):

```json
{
  "name": "checkout-experiment-test",
  "feature_flag_name": "checkout-experiment",
  "authentication_flow": "authentication",
  "allocation_strategy": "percentage",
  "allocations": [
    { "variation_name": "control", "is_control": true, "weight": 50 },
    { "variation_name": "variant-a", "is_control": false, "weight": 50 }
  ]
}
```

## Portals

> **Early Access.** Universal Portals is an Early Access feature that must be enabled on the tenant. The Deploy CLI client needs the `read:portals`, `create:portals`, `update:portals` and `delete:portals` scopes. If the feature isn't enabled for the tenant, portals are skipped on export, and an import that configures portals skips them with a warning.

A portal is a customer-facing self-service site made of a sidebar, pages and page components, signed in through an OAuth client.

Notes and guardrails:

- **Portals are matched by `slug`.** The slug is unique per tenant. The `name` is not unique, so two portals may share a name. Changing the slug of a portal in the configuration creates a new portal; the old one is only deleted with `AUTH0_ALLOW_DELETE=true`. Directory exports name each file after the slug.
- **`client.client_secret` is write-only.** The API never returns it, so it is never exported and has to be added to the configuration, for example with a `##KEYWORD##` mapping. It is required to create a portal: an import that creates a portal without it fails during validation, before any resource is written, and so does the dry run. A `##KEYWORD##` with no mapping counts as missing. When updating, the `client` block is only sent if `client.client_secret` is configured, so an export can be re-imported into the same tenant unchanged. A configured secret is sent on every import and cannot be compared with the tenant's, so the dry run lists that portal as an update. An export does not keep the `client_secret` line, even with `AUTH0_PRESERVE_KEYWORDS`, so add it back after re-exporting.
- **Clearing blocks.** `navigation`, `pages` and `custom_code` left out of the configuration are not changed on the tenant, so a configuration can manage only part of a portal. To clear one, set it empty (for example `navigation:` in YAML or `null` in JSON) with `AUTH0_ALLOW_DELETE=true`; without it the CLI warns and leaves the block unchanged. The dry run previews the clearing as an update, and gives the same warning when deletes are off.
- **The client application is referenced by name.** `client.client_id` is exported as the application's `name` and resolved to its id on import, so the application can be created in the same import. A value that matches no application is sent as is. Changing the application without supplying `client.client_secret` is not applied; the import and the dry run warn instead.
- **Forms are referenced by name.** The `form_id` of form components, including those inside sections, is exported as the form's `name` and resolved to its id on import. Forms are processed before portals, so a form created in the same import can be referenced. A value that matches no form is sent as is.
- **Sidebar components.** Use the `v2` types (`sidebar:component:auth0:external_link:v2` and `sidebar:component:auth0:internal_link:v2`). The deprecated `sidebar:component:auth0:external_link` and `sidebar:component:auth0:internal_link` types are still sent as configured, with a warning in the import and the dry run.
- `custom_code.head` is only injected when the portal is served from a custom domain.
- The API lists at most 50 portals without pagination. If the tenant has that many, the CLI warns that portals beyond the first 50 are not exported or managed. Those portals are never updated or deleted. A configured portal whose slug belongs to one of them is previewed as a create, and the import fails with a message saying the portal may exist but is not listed; portal updates in that run are not applied. A directory export at the limit keeps local portal files it cannot match, instead of removing them.
- `id`, `created_at` and `updated_at` are read-only. They are not exported and are ignored on create and update.

### Schema Properties

| Property      | Type     | Required  | Description                                                                                                                                                                                                                                                 |
| ------------- | -------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slug`        | `string` | Yes       | URL slug of the portal. Unique per tenant; used as the matching key.                                                                                                                                                                                        |
| `name`        | `string` | Yes       | Display name (1–150 characters). Not unique.                                                                                                                                                                                                                |
| `client`      | `object` | On create | `{ token_endpoint_auth_method: "client_secret_post", client_id, client_secret }`; `token_endpoint_auth_method` and `client_id` are required when `client` is set. `client_id` is the application name. `client_secret` is write-only and is never exported. |
| `navigation`  | `object` | No        | `{ sidebar: { components: [...] } }`. Each component is `{ type, config }`.                                                                                                                                                                                 |
| `pages`       | `object` | No        | `{ default: "<page slug>", standard: [{ title, slug, components: [...] }] }`.                                                                                                                                                                               |
| `custom_code` | `object` | No        | `{ head: "<html>" }` (1–10000 characters), injected into the `<head>` when served from a custom domain.                                                                                                                                                     |

### YAML Example

```yaml
# Contents of ./tenant.yaml
portals:
  - slug: support
    name: 'Support Portal'
    client:
      token_endpoint_auth_method: client_secret_post
      client_id: 'My App'
      client_secret: '##PORTAL_CLIENT_SECRET##'
    navigation:
      sidebar:
        components:
          - type: 'sidebar:component:auth0:external_link:v2'
            config:
              label: 'Documentation'
              href: 'https://example.com/docs'
          - type: 'sidebar:component:auth0:internal_link:v2'
            config:
              label: 'Home'
              page_slug: 'home'
    pages:
      default: home
      standard:
        - title: 'Home'
          slug: home
          components:
            - type: 'page:component:auth0:typography:heading'
              config:
                title: 'Welcome'
            - type: 'page:component:auth0:form'
              config:
                form_id: 'My Signup Form'
                completion_message: 'Thanks for signing up'
    custom_code:
      head: '<style>body { font-family: sans-serif; }</style>'
```

### Directory Example

Folder: `./portals/`

Each portal is stored as a separate JSON file named after its slug (e.g. `support.json`):

```json
{
  "slug": "support",
  "name": "Support Portal",
  "client": {
    "token_endpoint_auth_method": "client_secret_post",
    "client_id": "My App",
    "client_secret": "##PORTAL_CLIENT_SECRET##"
  },
  "navigation": {
    "sidebar": {
      "components": [
        {
          "type": "sidebar:component:auth0:external_link:v2",
          "config": { "label": "Documentation", "href": "https://example.com/docs" }
        }
      ]
    }
  },
  "pages": {
    "default": "home",
    "standard": [
      {
        "title": "Home",
        "slug": "home",
        "components": [
          {
            "type": "page:component:auth0:typography:heading",
            "config": { "title": "Welcome" }
          }
        ]
      }
    ]
  }
}
```
