// Observatoire des prix de l'abonnement (readr.agency/observatoire-prix-abonnement).
// Les données ne sont plus lisibles dans le code de la page : elles y sont chiffrées, et seule cette fonction
// sait les ouvrir. Elle n'envoie au visiteur que ce que son rapport affiche, par petites quantités, avec des
// limites par adresse e-mail et par connexion.
// Aucune donnée ni aucun secret dans ce dépôt. La clé est calculée à partir d'une variable déjà présente chez Netlify.
// Fichier assemblé : la bibliothèque @netlify/blobs, puis les calculs du rapport, puis la fonction (en bas).
// observatoire.src.mjs
import crypto from "node:crypto";
import zlib from "node:zlib";
import dns from "node:dns/promises";

// ../../srv/node_modules/@netlify/runtime-utils/dist/main.js
var getString = (input) => typeof input === "string" ? input : JSON.stringify(input);
var base64Decode = globalThis.Buffer ? (input) => Buffer.from(input, "base64").toString() : (input) => atob(input);
var base64Encode = globalThis.Buffer ? (input) => Buffer.from(getString(input)).toString("base64") : (input) => btoa(getString(input));
var UNIT_TO_MS = { ms: 1, s: 1e3, m: 60 * 1e3, h: 60 * 60 * 1e3, d: 24 * 60 * 60 * 1e3 };
var getEnvironment = () => {
  const { Deno, Netlify, process: process2 } = globalThis;
  return Netlify?.env ?? Deno?.env ?? {
    delete: (key) => delete process2?.env[key],
    get: (key) => process2?.env[key],
    has: (key) => Boolean(process2?.env[key]),
    set: (key, value) => {
      if (process2?.env) {
        process2.env[key] = value;
      }
    },
    toObject: () => process2?.env ?? {}
  };
};

// ../../srv/node_modules/@netlify/otel/dist/main.js
var GET_TRACER = "__netlify__getTracer";
var getTracer = (name, version) => {
  return globalThis[GET_TRACER]?.(name, version);
};
function withActiveSpan(tracer, name, optionsOrFn, contextOrFn, fn) {
  const func = typeof contextOrFn === "function" ? contextOrFn : typeof optionsOrFn === "function" ? optionsOrFn : fn;
  if (!func) {
    throw new Error("function to execute with active span is missing");
  }
  if (!tracer) {
    return func();
  }
  return tracer.withActiveSpan(name, optionsOrFn, contextOrFn, func);
}

// ../../srv/node_modules/@netlify/blobs/dist/chunk-SQCJ2S3G.js
var getEnvironmentContext = () => {
  const context = globalThis.netlifyBlobsContext || getEnvironment().get("NETLIFY_BLOBS_CONTEXT");
  if (typeof context !== "string" || !context) {
    return {};
  }
  const data = base64Decode(context);
  try {
    return JSON.parse(data);
  } catch {
  }
  return {};
};
var MissingBlobsEnvironmentError = class extends Error {
  constructor(requiredProperties) {
    super(
      `The environment has not been configured to use Netlify Blobs. To use it manually, supply the following properties when creating a store: ${requiredProperties.join(
        ", "
      )}`
    );
    this.name = "MissingBlobsEnvironmentError";
  }
};
var BASE64_PREFIX = "b64;";
var METADATA_HEADER_INTERNAL = "x-amz-meta-user";
var METADATA_HEADER_EXTERNAL = "netlify-blobs-metadata";
var METADATA_MAX_SIZE = 2 * 1024;
var encodeMetadata = (metadata) => {
  if (!metadata) {
    return null;
  }
  const encodedObject = base64Encode(JSON.stringify(metadata));
  const payload = `b64;${encodedObject}`;
  if (METADATA_HEADER_EXTERNAL.length + payload.length > METADATA_MAX_SIZE) {
    throw new Error("Metadata object exceeds the maximum size");
  }
  return payload;
};
var decodeMetadata = (header) => {
  if (!header?.startsWith(BASE64_PREFIX)) {
    return {};
  }
  const encodedData = header.slice(BASE64_PREFIX.length);
  const decodedData = base64Decode(encodedData);
  const metadata = JSON.parse(decodedData);
  return metadata;
};
var getMetadataFromResponse = (response) => {
  if (!response.headers) {
    return {};
  }
  const value = response.headers.get(METADATA_HEADER_EXTERNAL) || response.headers.get(METADATA_HEADER_INTERNAL);
  try {
    return decodeMetadata(value);
  } catch {
    throw new Error(
      "An internal error occurred while trying to retrieve the metadata for an entry. Please try updating to the latest version of the Netlify Blobs client."
    );
  }
};
var NF_ERROR = "x-nf-error";
var NF_REQUEST_ID = "x-nf-request-id";
var DEPLOY_STORE_PREFIX = "deploy:";
var SITE_STORE_PREFIX = "site:";
var isDeniedWrite = (res, { method, storeName }) => (res.status === 401 || res.status === 403) && (method === "put" || method === "delete") && storeName !== void 0 && !storeName.startsWith(DEPLOY_STORE_PREFIX);
var blobsErrorMessage = (res, context, responseBody) => {
  let details = res.headers.get(NF_ERROR) || `${res.status} status code`;
  if (res.headers.has(NF_REQUEST_ID)) {
    details += `, ID: ${res.headers.get(NF_REQUEST_ID)}`;
  }
  if (isDeniedWrite(res, context)) {
    const storeName = context.storeName?.startsWith(SITE_STORE_PREFIX) ? context.storeName.slice(SITE_STORE_PREFIX.length) : context.storeName;
    const summary = `Netlify Blobs could not write to store '${storeName}' (${details}).`;
    if (context.edgeAccess) {
      return summary;
    }
    return `${summary} Builds and build plugins can only write to deploy-specific stores: use 'getDeployStore' instead of 'getStore', or pass a 'token' with write access to the store. If this code is not running in a build, check that the token and site ID are valid. See https://docs.netlify.com/build/data-and-storage/netlify-blobs/#deploy-specific-stores`;
  }
  let message = `Netlify Blobs has generated an internal error (${details})`;
  if (!res.headers.get(NF_ERROR) && responseBody) {
    message += `: ${responseBody}`;
  }
  return message;
};
var BlobsInternalError = class extends Error {
  constructor(res, context = {}, responseBody) {
    super(blobsErrorMessage(res, context, responseBody));
    this.name = "BlobsInternalError";
    this.status = res.status;
    this.responseBody = responseBody;
  }
};
var createBlobsInternalError = async (res, context = {}) => {
  const responseBody = await res.clone().text().catch(() => void 0);
  return new BlobsInternalError(res, context, responseBody);
};
var discardBody = async (res) => {
  await res.body?.cancel().catch(() => {
  });
};
var collectIterator = async (iterator) => {
  const result = [];
  for await (const item of iterator) {
    result.push(item);
  }
  return result;
};
function withSpan(span, name, fn) {
  if (span) return fn(span);
  return withActiveSpan(getTracer(), name, (span2) => {
    return fn(span2);
  });
}
var BlobsConsistencyError = class extends Error {
  constructor() {
    super(
      `Netlify Blobs has failed to perform a read using strong consistency because the environment has not been configured with a 'uncachedEdgeURL' property`
    );
    this.name = "BlobsConsistencyError";
  }
};
var REGION_AUTO = "auto";
var regions = {
  "us-east-1": true,
  "us-east-2": true,
  "eu-central-1": true,
  "ap-southeast-1": true,
  "ap-southeast-2": true
};
var isValidRegion = (input) => Object.keys(regions).includes(input);
var InvalidBlobsRegionError = class extends Error {
  constructor(region) {
    super(
      `${region} is not a supported Netlify Blobs region. Supported values are: ${Object.keys(regions).join(", ")}.`
    );
    this.name = "InvalidBlobsRegionError";
  }
};
var DEFAULT_RETRY_DELAY = getEnvironment().get("NODE_ENV") === "test" ? 1 : 5e3;
var MIN_RETRY_DELAY = 1e3;
var MAX_RETRY = 5;
var RATE_LIMIT_HEADER = "X-RateLimit-Reset";
var fetchAndRetry = async (fetch2, url, options, attemptsLeft = MAX_RETRY, getRetryUrl) => {
  try {
    const res = await fetch2(url, options);
    const isRetryable = res.status === 429 || res.status >= 500 || getRetryUrl !== void 0 && res.status === 403;
    if (attemptsLeft > 0 && isRetryable) {
      await discardBody(res);
      const delay = getDelay(res.headers.get(RATE_LIMIT_HEADER));
      await sleep(delay);
      const retryUrl = getRetryUrl ? await getRetryUrl() : url;
      return fetchAndRetry(fetch2, retryUrl, options, attemptsLeft - 1, getRetryUrl);
    }
    return res;
  } catch (error) {
    if (attemptsLeft === 0) {
      throw error;
    }
    const delay = getDelay();
    await sleep(delay);
    const retryUrl = getRetryUrl ? await getRetryUrl() : url;
    return fetchAndRetry(fetch2, retryUrl, options, attemptsLeft - 1, getRetryUrl);
  }
};
var getDelay = (rateLimitReset) => {
  if (!rateLimitReset) {
    return DEFAULT_RETRY_DELAY;
  }
  return Math.max(Number(rateLimitReset) * 1e3 - Date.now(), MIN_RETRY_DELAY);
};
var sleep = (ms) => new Promise((resolve) => {
  setTimeout(resolve, ms);
});
var SIGNED_URL_ACCEPT_HEADER = "application/json;type=signed-url";
var Client = class {
  /**
   * Whether requests reach Blobs through the edge rather than the API. Only
   * runtime environments are given an edge URL.
   */
  get edgeAccess() {
    return this.edgeURL !== void 0;
  }
  constructor({ apiURL, consistency, edgeURL, fetch: fetch2, region, siteID, token, uncachedEdgeURL }) {
    this.apiURL = apiURL;
    this.consistency = consistency ?? "eventual";
    this.edgeURL = edgeURL;
    this.fetch = fetch2 ?? globalThis.fetch;
    this.region = region;
    this.siteID = siteID;
    this.token = token;
    this.uncachedEdgeURL = uncachedEdgeURL;
    if (!this.fetch) {
      throw new Error(
        "Netlify Blobs could not find a `fetch` client in the global scope. You can either update your runtime to a version that includes `fetch` (like Node.js 18.0.0 or above), or you can supply your own implementation using the `fetch` property."
      );
    }
  }
  async getFinalRequest({
    consistency: opConsistency,
    key,
    metadata,
    method,
    parameters = {},
    storeName
  }) {
    const encodedMetadata = encodeMetadata(metadata);
    const consistency = opConsistency ?? this.consistency;
    let urlPath = `/${this.siteID}`;
    if (storeName) {
      urlPath += `/${storeName}`;
    }
    if (key) {
      urlPath += `/${key}`;
    }
    if (this.edgeURL) {
      if (consistency === "strong" && !this.uncachedEdgeURL) {
        throw new BlobsConsistencyError();
      }
      const headers = {
        authorization: `Bearer ${this.token}`
      };
      if (encodedMetadata) {
        headers[METADATA_HEADER_INTERNAL] = encodedMetadata;
      }
      if (this.region) {
        urlPath = `/region:${this.region}${urlPath}`;
      }
      const url2 = new URL(urlPath, consistency === "strong" ? this.uncachedEdgeURL : this.edgeURL);
      for (const key2 in parameters) {
        url2.searchParams.set(key2, parameters[key2]);
      }
      return {
        headers,
        url: url2.toString()
      };
    }
    const apiHeaders = { authorization: `Bearer ${this.token}` };
    const url = new URL(`/api/v1/blobs${urlPath}`, this.apiURL ?? "https://api.netlify.com");
    for (const key2 in parameters) {
      url.searchParams.set(key2, parameters[key2]);
    }
    if (this.region) {
      url.searchParams.set("region", this.region);
    }
    if (storeName === void 0 || key === void 0) {
      return {
        headers: apiHeaders,
        url: url.toString()
      };
    }
    if (encodedMetadata) {
      apiHeaders[METADATA_HEADER_EXTERNAL] = encodedMetadata;
    }
    if (method === "head" || method === "delete") {
      return {
        headers: apiHeaders,
        url: url.toString()
      };
    }
    const res = await this.fetch(url.toString(), {
      headers: { ...apiHeaders, accept: SIGNED_URL_ACCEPT_HEADER },
      method
    });
    if (res.status !== 200) {
      throw await createBlobsInternalError(res, { edgeAccess: this.edgeAccess, method, storeName });
    }
    const { url: signedURL } = await res.json();
    const userHeaders = encodedMetadata ? { [METADATA_HEADER_INTERNAL]: encodedMetadata } : void 0;
    return {
      headers: userHeaders,
      url: signedURL
    };
  }
  async makeRequest({
    body,
    conditions = {},
    consistency,
    headers: extraHeaders,
    key,
    metadata,
    method,
    parameters,
    storeName
  }) {
    const { headers: baseHeaders = {}, url } = await this.getFinalRequest({
      consistency,
      key,
      metadata,
      method,
      parameters,
      storeName
    });
    const headers = {
      ...baseHeaders,
      ...extraHeaders
    };
    if (method === "put") {
      headers["cache-control"] = "max-age=0, stale-while-revalidate=60";
    }
    if ("onlyIfMatch" in conditions && conditions.onlyIfMatch) {
      headers["if-match"] = conditions.onlyIfMatch;
    } else if ("onlyIfNew" in conditions && conditions.onlyIfNew) {
      headers["if-none-match"] = "*";
    }
    const options = {
      body,
      headers,
      method
    };
    if (body instanceof ReadableStream) {
      options.duplex = "half";
    }
    const usesSignedUrl = !this.edgeURL && key !== void 0 && storeName !== void 0 && method !== "head" && method !== "delete";
    let getRetryUrl;
    if (usesSignedUrl) {
      getRetryUrl = async () => {
        const finalRequest = await this.getFinalRequest({ consistency, key, metadata, method, parameters, storeName });
        return finalRequest.url;
      };
    }
    return fetchAndRetry(this.fetch, url, options, void 0, getRetryUrl);
  }
};
var getClientOptions = (options, contextOverride) => {
  const context = contextOverride ?? getEnvironmentContext();
  const siteID = context.siteID ?? options.siteID;
  const token = context.token ?? options.token;
  if (!siteID || !token) {
    throw new MissingBlobsEnvironmentError(["siteID", "token"]);
  }
  if (options.region !== void 0 && !isValidRegion(options.region)) {
    throw new InvalidBlobsRegionError(options.region);
  }
  const clientOptions = {
    apiURL: context.apiURL ?? options.apiURL,
    consistency: options.consistency,
    edgeURL: context.edgeURL ?? options.edgeURL,
    fetch: options.fetch,
    region: options.region,
    siteID,
    token,
    uncachedEdgeURL: context.uncachedEdgeURL ?? options.uncachedEdgeURL
  };
  return clientOptions;
};

// ../../srv/node_modules/@netlify/blobs/dist/main.js
var LEGACY_STORE_INTERNAL_PREFIX = "netlify-internal/legacy-namespace/";
var STATUS_OK = 200;
var STATUS_PRE_CONDITION_FAILED = 412;
var STATUS_CONFLICT = 409;
var Store = class _Store {
  constructor(options) {
    this.client = options.client;
    if ("deployID" in options) {
      _Store.validateDeployID(options.deployID);
      let name = DEPLOY_STORE_PREFIX + options.deployID;
      if (options.name) {
        name += `:${options.name}`;
      }
      this.name = name;
    } else if (options.name.startsWith(LEGACY_STORE_INTERNAL_PREFIX)) {
      const storeName = options.name.slice(LEGACY_STORE_INTERNAL_PREFIX.length);
      _Store.validateStoreName(storeName);
      this.name = storeName;
    } else {
      _Store.validateStoreName(options.name);
      this.name = SITE_STORE_PREFIX + options.name;
    }
  }
  async delete(key) {
    const res = await this.client.makeRequest({ key, method: "delete", storeName: this.name });
    await discardBody(res);
    if (![200, 204, 404].includes(res.status)) {
      throw new BlobsInternalError(res, {
        edgeAccess: this.client.edgeAccess,
        method: "delete",
        storeName: this.name
      });
    }
  }
  async deleteAll() {
    let totalDeletedBlobs = 0;
    let hasMore = true;
    while (hasMore) {
      const res = await this.client.makeRequest({ method: "delete", storeName: this.name });
      if (res.status !== 200) {
        await discardBody(res);
        throw new BlobsInternalError(res, {
          edgeAccess: this.client.edgeAccess,
          method: "delete",
          storeName: this.name
        });
      }
      const data = await res.json();
      if (typeof data.blobs_deleted !== "number") {
        throw new BlobsInternalError(res);
      }
      totalDeletedBlobs += data.blobs_deleted;
      hasMore = typeof data.has_more === "boolean" && data.has_more;
    }
    return {
      deletedBlobs: totalDeletedBlobs
    };
  }
  async get(key, options) {
    return withSpan(options?.span, "blobs.get", async (span) => {
      const { consistency, type } = options ?? {};
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.type": type,
        "blobs.method": "GET",
        "blobs.consistency": consistency
      });
      const res = await this.client.makeRequest({
        consistency,
        key,
        method: "get",
        storeName: this.name
      });
      span?.setAttributes({
        "blobs.response.body.size": res.headers.get("content-length") ?? void 0,
        "blobs.response.status": res.status
      });
      if (res.status === 404) {
        await discardBody(res);
        return null;
      }
      if (res.status !== 200) {
        await discardBody(res);
        throw new BlobsInternalError(res);
      }
      if (type === void 0 || type === "text") {
        return res.text();
      }
      if (type === "arrayBuffer") {
        return res.arrayBuffer();
      }
      if (type === "blob") {
        return res.blob();
      }
      if (type === "json") {
        return res.json();
      }
      if (type === "stream") {
        return res.body;
      }
      await discardBody(res);
      throw new BlobsInternalError(res);
    });
  }
  async getMetadata(key, options = {}) {
    return withSpan(options?.span, "blobs.getMetadata", async (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "HEAD",
        "blobs.consistency": options.consistency
      });
      const res = await this.client.makeRequest({
        consistency: options.consistency,
        key,
        method: "head",
        storeName: this.name
      });
      span?.setAttributes({
        "blobs.response.status": res.status
      });
      if (res.status === 404) {
        return null;
      }
      if (res.status !== 200 && res.status !== 304) {
        throw new BlobsInternalError(res);
      }
      const etag = res?.headers.get("etag") ?? void 0;
      const metadata = getMetadataFromResponse(res);
      const result = {
        etag,
        metadata
      };
      return result;
    });
  }
  async getWithMetadata(key, options) {
    return withSpan(options?.span, "blobs.getWithMetadata", async (span) => {
      const { consistency, etag: requestETag, type } = options ?? {};
      const headers = requestETag ? { "if-none-match": requestETag } : void 0;
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "GET",
        "blobs.consistency": options?.consistency,
        "blobs.type": type,
        "blobs.request.etag": requestETag
      });
      const res = await this.client.makeRequest({
        consistency,
        headers,
        key,
        method: "get",
        storeName: this.name
      });
      const responseETag = res?.headers.get("etag") ?? void 0;
      span?.setAttributes({
        "blobs.response.body.size": res.headers.get("content-length") ?? void 0,
        "blobs.response.etag": responseETag,
        "blobs.response.status": res.status
      });
      if (res.status === 404) {
        await discardBody(res);
        return null;
      }
      if (res.status !== 200 && res.status !== 304) {
        await discardBody(res);
        throw new BlobsInternalError(res);
      }
      const metadata = getMetadataFromResponse(res);
      const result = {
        etag: responseETag,
        metadata
      };
      if (res.status === 304 && requestETag) {
        return { data: null, ...result };
      }
      if (type === void 0 || type === "text") {
        return { data: await res.text(), ...result };
      }
      if (type === "arrayBuffer") {
        return { data: await res.arrayBuffer(), ...result };
      }
      if (type === "blob") {
        return { data: await res.blob(), ...result };
      }
      if (type === "json") {
        return { data: await res.json(), ...result };
      }
      if (type === "stream") {
        return { data: res.body, ...result };
      }
      await discardBody(res);
      throw new Error(`Invalid 'type' property: ${type}. Expected: arrayBuffer, blob, json, stream, or text.`);
    });
  }
  list(options = {}) {
    return withSpan(options.span, "blobs.list", (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.method": "GET",
        "blobs.list.paginate": options.paginate ?? false
      });
      const iterator = this.getListIterator(options);
      if (options.paginate) {
        return iterator;
      }
      return collectIterator(iterator).then(
        (items) => items.reduce(
          (acc, item) => ({
            blobs: [...acc.blobs, ...item.blobs],
            directories: [...acc.directories, ...item.directories]
          }),
          { blobs: [], directories: [] }
        )
      );
    });
  }
  async set(key, data, options = {}) {
    return withSpan(options.span, "blobs.set", async (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "PUT",
        "blobs.data.size": typeof data == "string" ? data.length : data instanceof Blob ? data.size : data.byteLength,
        "blobs.data.type": typeof data == "string" ? "string" : data instanceof Blob ? "blob" : "arrayBuffer",
        "blobs.atomic": Boolean(options.onlyIfMatch ?? options.onlyIfNew)
      });
      _Store.validateKey(key);
      const conditions = _Store.getConditions(options);
      const res = await this.client.makeRequest({
        conditions,
        body: data,
        key,
        metadata: options.metadata,
        method: "put",
        storeName: this.name
      });
      const etag = res.headers.get("etag") ?? "";
      span?.setAttributes({
        "blobs.response.etag": etag,
        "blobs.response.status": res.status
      });
      if (conditions) {
        if (res.status === STATUS_PRE_CONDITION_FAILED || res.status === STATUS_CONFLICT) {
          await discardBody(res);
          return { modified: false };
        }
        if (res.ok) {
          await discardBody(res);
          return { etag, modified: true };
        }
        throw await createBlobsInternalError(res, {
          edgeAccess: this.client.edgeAccess,
          method: "put",
          storeName: this.name
        });
      }
      if (res.status === STATUS_OK) {
        await discardBody(res);
        return {
          etag,
          modified: true
        };
      }
      throw await createBlobsInternalError(res, {
        edgeAccess: this.client.edgeAccess,
        method: "put",
        storeName: this.name
      });
    });
  }
  async setJSON(key, data, options = {}) {
    return withSpan(options.span, "blobs.setJSON", async (span) => {
      span?.setAttributes({
        "blobs.store": this.name,
        "blobs.key": key,
        "blobs.method": "PUT",
        "blobs.data.type": "json",
        "blobs.atomic": Boolean(options.onlyIfMatch ?? options.onlyIfNew)
      });
      _Store.validateKey(key);
      const conditions = _Store.getConditions(options);
      const payload = JSON.stringify(data);
      const headers = {
        "content-type": "application/json"
      };
      const res = await this.client.makeRequest({
        conditions,
        body: payload,
        headers,
        key,
        metadata: options.metadata,
        method: "put",
        storeName: this.name
      });
      const etag = res.headers.get("etag") ?? "";
      span?.setAttributes({
        "blobs.response.etag": etag,
        "blobs.response.status": res.status
      });
      if (conditions) {
        if (res.status === STATUS_PRE_CONDITION_FAILED || res.status === STATUS_CONFLICT) {
          await discardBody(res);
          return { modified: false };
        }
        if (res.ok) {
          await discardBody(res);
          return { etag, modified: true };
        }
        throw await createBlobsInternalError(res, {
          edgeAccess: this.client.edgeAccess,
          method: "put",
          storeName: this.name
        });
      }
      if (res.status === STATUS_OK) {
        await discardBody(res);
        return {
          etag,
          modified: true
        };
      }
      throw await createBlobsInternalError(res, {
        edgeAccess: this.client.edgeAccess,
        method: "put",
        storeName: this.name
      });
    });
  }
  static formatListResultBlob(result) {
    if (!result.key) {
      return null;
    }
    return {
      etag: result.etag,
      key: result.key
    };
  }
  static getConditions(options) {
    if ("onlyIfMatch" in options && "onlyIfNew" in options) {
      throw new Error(
        `The 'onlyIfMatch' and 'onlyIfNew' options are mutually exclusive. Using 'onlyIfMatch' will make the write succeed only if there is an entry for the key with the given content, while 'onlyIfNew' will make the write succeed only if there is no entry for the key.`
      );
    }
    if ("onlyIfMatch" in options && options.onlyIfMatch) {
      if (typeof options.onlyIfMatch !== "string") {
        throw new Error(`The 'onlyIfMatch' property expects a string representing an ETag.`);
      }
      return {
        onlyIfMatch: options.onlyIfMatch
      };
    }
    if ("onlyIfNew" in options && options.onlyIfNew) {
      if (typeof options.onlyIfNew !== "boolean") {
        throw new Error(
          `The 'onlyIfNew' property expects a boolean indicating whether the write should fail if an entry for the key already exists.`
        );
      }
      return {
        onlyIfNew: true
      };
    }
  }
  static validateKey(key) {
    if (key === "") {
      throw new Error("Blob key must not be empty.");
    }
    if (key.startsWith("/") || key.startsWith("%2F")) {
      throw new Error("Blob key must not start with forward slash (/).");
    }
    if (new TextEncoder().encode(key).length > 600) {
      throw new Error(
        "Blob key must be a sequence of Unicode characters whose UTF-8 encoding is at most 600 bytes long."
      );
    }
  }
  static validateDeployID(deployID) {
    if (!/^\w{1,24}$/.test(deployID)) {
      throw new Error(`'${deployID}' is not a valid Netlify deploy ID.`);
    }
  }
  static validateStoreName(name) {
    if (name.includes("/") || name.includes("%2F")) {
      throw new Error("Store name must not contain forward slashes (/).");
    }
    if (new TextEncoder().encode(name).length > 64) {
      throw new Error(
        "Store name must be a sequence of Unicode characters whose UTF-8 encoding is at most 64 bytes long."
      );
    }
  }
  getListIterator(options) {
    const { client, name: storeName } = this;
    const parameters = {};
    if (options?.prefix) {
      parameters.prefix = options.prefix;
    }
    if (options?.directories) {
      parameters.directories = "true";
    }
    return {
      [Symbol.asyncIterator]() {
        let currentCursor = null;
        let done = false;
        return {
          async next() {
            return withSpan(options?.span, "blobs.list.next", async (span) => {
              span?.setAttributes({
                "blobs.store": storeName,
                "blobs.method": "GET",
                "blobs.list.paginate": options?.paginate ?? false,
                "blobs.list.done": done,
                "blobs.list.cursor": currentCursor ?? void 0
              });
              if (done) {
                return { done: true, value: void 0 };
              }
              const nextParameters = { ...parameters };
              if (currentCursor !== null) {
                nextParameters.cursor = currentCursor;
              }
              const res = await client.makeRequest({
                method: "get",
                parameters: nextParameters,
                storeName
              });
              span?.setAttributes({
                "blobs.response.status": res.status
              });
              let blobs = [];
              let directories = [];
              if (![200, 204, 404].includes(res.status)) {
                await discardBody(res);
                throw new BlobsInternalError(res);
              }
              if (res.status === 404) {
                await discardBody(res);
                done = true;
              } else {
                const page = await res.json();
                if (page.next_cursor) {
                  currentCursor = page.next_cursor;
                } else {
                  done = true;
                }
                blobs = (page.blobs ?? []).map(_Store.formatListResultBlob).filter(Boolean);
                directories = page.directories ?? [];
              }
              return {
                done: false,
                value: {
                  blobs,
                  directories
                }
              };
            });
          }
        };
      }
    };
  }
};
var getDeployStoreRegion = (clientOptions, context) => {
  if (clientOptions.region) {
    return clientOptions.region;
  }
  if (clientOptions.edgeURL || clientOptions.uncachedEdgeURL) {
    if (!context.primaryRegion) {
      throw new Error(
        "When accessing a deploy store, the Netlify Blobs client needs to be configured with a region, and one was not found in the environment. To manually set the region, set the `region` property in the store options. If you are using the Netlify CLI, you may have an outdated version; run `npm install -g netlify-cli@latest` to update and try again."
      );
    }
    return context.primaryRegion;
  }
  return REGION_AUTO;
};
var getStore = (input, options) => {
  if (typeof input === "string") {
    const contextOverride = options?.siteID && options?.token ? { siteID: options?.siteID, token: options?.token } : void 0;
    const clientOptions = getClientOptions(options ?? {}, contextOverride);
    const client = new Client(clientOptions);
    return new Store({ client, name: input });
  }
  if (typeof input?.name === "string") {
    const { name } = input;
    const contextOverride = input?.siteID && input?.token ? { siteID: input?.siteID, token: input?.token } : void 0;
    const clientOptions = getClientOptions(input, contextOverride);
    if (!name) {
      throw new MissingBlobsEnvironmentError(["name"]);
    }
    const client = new Client(clientOptions);
    return new Store({ client, name });
  }
  if (typeof input?.deployID === "string") {
    const context = getEnvironmentContext();
    const clientOptions = getClientOptions(input, context);
    const { deployID } = input;
    if (!deployID) {
      throw new MissingBlobsEnvironmentError(["deployID"]);
    }
    clientOptions.region = getDeployStoreRegion(clientOptions, context);
    const client = new Client(clientOptions);
    return new Store({ client, deployID });
  }
  throw new Error(
    "The `getStore` method requires the name of the store as a string or as the `name` property of an options object"
  );
};

// coeur.mjs
var FAMS = ["Quotidiens nationaux", "PQR", "Magazines", "Pure players"];
var GEN = { "Quotidiens nationaux": "des quotidiens nationaux", PQR: "de la PQR", Magazines: "des magazines", "Pure players": "des pure players" };
var SH = { "Quotidiens nationaux": "quotidiens nationaux", PQR: "PQR", Magazines: "magazines", "Pure players": "pure players" };
var PL = { "Quotidiens nationaux": "quotidiens nationaux", PQR: "titres de PQR", Magazines: "magazines", "Pure players": "pure players" };
var SG = { "Quotidiens nationaux": "quotidien national", PQR: "titre de PQR", Magazines: "magazine", "Pure players": "pure player" };
var LONG = { S: "Site et appli seuls", J: "Avec le journal numérique", P: "Papier + numérique", D: "Tout le numérique" };
var SHORT = { S: "Site et appli", J: "Journal numérique", P: "Papier + num.", "?": "À vérifier", E: "Écartée" };
var TYF = { "Tous les types": "", "Site et appli": "S", "Journal numérique": "J", "Papier + numérique": "P", "Écartées ou à vérifier": "?E" };
var GR = { N: { l: "Numérique", t: "SJ", p: "sur le numérique" }, P: { l: "Papier + numérique", t: "P", p: "en papier + numérique" } };
var MOIS = ["janv.", "févr.", "mars", "avril", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
var LG = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
var TOUT = "Tout le marché";
var PAGE = 20;
var esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
var gras = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
var flat = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").trim();
var nu = (t) => flat(t).replace(/^(le |la |les |l'|the )/, "").replace(/[^a-z0-9]/g, "");
var eur = (v) => {
  v = Math.round(v * 100 + 1e-6) / 100;
  return (Number.isInteger(v) ? String(v) : v.toFixed(2)).replace(".", ",") + " €";
};
var med = (a) => {
  a = a.slice().sort((x, y) => x - y);
  const k = a.length;
  return k % 2 ? a[(k - 1) / 2] : Math.round((a[k / 2 - 1] + a[k / 2]) * 50 + 1e-6) / 100;
};
var gap = (d) => {
  d = Math.round(d * 100) / 100;
  return (d > 0 ? "+" : "−") + eur(Math.abs(d));
};
var pc = (v) => "−" + Math.floor(v + 0.5) + " %";
var domaine = (t) => flat(t).replace(/^https?:\/\//, "").replace(/^www\d?\./, "").split(/[\/?#\s]/)[0];
var lab = (t, f) => t === "J" && f === "Magazines" ? "Avec le magazine numérique" : LONG[t];
var et = (L) => L.length < 2 ? L.join("") : L.slice(0, -1).join(", ") + " et " + L[L.length - 1];
var uniq = (L) => L.filter((x, i) => L.indexOf(x) === i);
var noms = (L) => {
  L = uniq(L);
  return L.length > 3 ? L.slice(0, 2).join(", ") + " et " + (L.length - 2) + " autres" : et(L);
};
var cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
var bas = (t) => t.charAt(0).toLowerCase() + t.slice(1);
var dl = (d) => (d.slice(8) === "01" ? "1er" : +d.slice(8)) + " " + LG[+d.slice(5, 7) - 1] + " " + d.slice(0, 4);
var dc = (d, an) => (d.slice(8) === "01" ? "1er" : +d.slice(8)) + " " + MOIS[+d.slice(5, 7) - 1] + (an === false ? "" : " " + d.slice(0, 4));
var cond = (o) => o.cond ? " (condition affichée : " + bas(o.cond) + ")" : "";
var raison = (n) => /week-end/.test(n) ? "papier du week-end" : /archiv/.test(n) ? "prix d’archive" : /non affiché/.test(n) ? "prix normal non affiché" : "hors médiane";
var de = (n) => /^Les /.test(n) ? "des " + n.slice(4) : /^Le /.test(n) ? "du " + n.slice(3) : /^[AEIOUÉ]/i.test(n) && !/^USA/.test(n) ? "d’" + n : "de " + n;
var nt = (n) => n + (n > 1 ? " titres" : " titre");
var AL = { obs: "nouvelobs.com", lobs: "nouvelobs.com", nouvelobservateur: "nouvelobs.com", dna: "dna.fr", jsl: "lejsl.com", nyt: "nytimes.com", ft: "ft.com", wsj: "wsj.com", faz: "faz.net", nzz: "nzz.ch", lci: "", jdd: "lejdd.fr", ledauphine: "ledauphine.com", dauphine: "ledauphine.com", sudouest: "sudouest.fr", lavoix: "lavoixdunord.fr", vdn: "lavoixdunord.fr", lexpress: "lexpress.fr", lepoint: "lepoint.fr", equipe: "lequipe.fr", inrocks: "lesinrocks.com", diplo: "monde-diplomatique.fr", mondediplo: "monde-diplomatique.fr", courrier: "courrierinternational.com", asi: "arretsurimages.net" };
function lev(a, b) {
  const n = b.length, p = [];
  let i, j, c, q;
  for (j = 0; j <= n; j++) p[j] = j;
  for (i = 1; i <= a.length; i++) {
    q = p[0];
    p[0] = i;
    for (j = 1; j <= n; j++) {
      c = p[j];
      p[j] = Math.min(p[j] + 1, p[j - 1] + 1, q + (a[i - 1] === b[j - 1] ? 0 : 1));
      q = c;
    }
  }
  return p[n];
}
function moteur(E) {
  const R = E.R, H = E.H, OM = E.O.M, TT = [], vu = {};
  R.forEach((r) => {
    if (!vu[r[0]]) {
      vu[r[0]] = 1;
      TT.push({ n: r[0], f: r[1], d: r[9] });
    }
  });
  const OP = E.O.P.map((a) => {
    const m = OM[a[0]], c = a[7] === 1;
    return { d: a[0], n: m[0], f: m[1], nom: a[1], occ: a[2], lim: a[3], deb: a[4], vu: a[5], fin: a[6], st: a[7], cond: a[8], L: c ? a[9] : null, res: c ? "" : a[9], av: c ? null : a[11] };
  });
  const byD = (d) => TT.find((x) => x.d === d) || null;
  function trouve(t) {
    const d = domaine(t), pt = d.indexOf(".") > 0;
    if (pt) {
      const x = TT.find((x2) => x2.d && (d === x2.d || d.slice(-x2.d.length - 1) === "." + x2.d));
      if (x) return x;
    }
    const n = nu(pt ? d.replace(/\.[a-z.]+$/, "") : t);
    if (n.length < 2) return n ? TT.find((x) => nu(x.n) === n) || null : null;
    if (Object.hasOwn(AL, n) && AL[n]) return byD(AL[n]);
    let best = null, bs = 99;
    TT.forEach((x) => {
      const a = nu(x.n), b = nu((x.d || "").replace(/\.[a-z.]+$/, ""));
      let s = 99;
      if (a === n || b === n) s = 0;
      else if (n.length >= 4 && (a.indexOf(n) === 0 || b.indexOf(n) === 0)) s = 1;
      else if (n.length >= 5) {
        const k = Math.min(lev(n, a), lev(n, b)), lim = n.length < 7 ? 1 : n.length < 11 ? 2 : 3;
        if (k <= lim) s = 1 + k;
      }
      if (s < bs || s === bs && best && FAMS.includes(x.f) && !FAMS.includes(best.f)) {
        bs = s;
        best = x;
      }
    });
    return bs < 99 ? best : null;
  }
  const DIG = (() => {
    const b = {};
    R.forEach((r) => {
      if (!"SJ".includes(r[2]) || r[5] == null || r[8] === 2) return;
      const o = b[r[0]];
      if (!o || r[8] === 1 && o[8] !== 1 || r[8] === o[8] && r[5] < o[5]) b[r[0]] = r;
    });
    return Object.values(b).map((r) => {
      const x = r.slice();
      x[2] = "D";
      return x;
    });
  })();
  const pool = (t) => t === "D" ? DIG : R.filter((r) => r[2] === t && r[8] !== 2);
  const refs = (f, t) => pool(t).filter((r) => r[1] === f && r[8] === 1 && r[5] != null);
  const suivis = (f) => TT.filter((x) => (f === TOUT ? FAMS.includes(x.f) : x.f === f) && R.some((r) => r[0] === x.n && !r[3].includes("archivée")));
  function meil(d, g, lim) {
    let b = null;
    OP.forEach((o) => {
      if (o.st !== 1 || o.d !== d || lim != null && o.lim !== lim) return;
      o.L.forEach((z) => {
        if (!GR[g].t.includes(z[1])) return;
        const c = { av: z[3], t: z[2], f: z[0], o };
        if (!b || (c.av || 0) > (b.av || 0) || (c.av || 0) === (b.av || 0) && o.lim > b.o.lim) b = c;
      });
    });
    return b;
  }
  const rang = (f, g, lim) => suivis(f).map((x) => ({ x, b: meil(x.d, g, lim) })).filter((z) => z.b);
  const mediO = (f, g, lim) => {
    const v = rang(f, g, lim).filter((z) => z.b.av).map((z) => z.b.av);
    return v.length ? { m: med(v), n: v.length, x: Math.max(...v) } : null;
  };
  function media(q) {
    const r = q.x ? null : trouve(q.m);
    if (r) {
      const P = {};
      ["S", "J", "P"].forEach((t) => {
        const L = R.filter((z) => z[0] === r.n && z[2] === t);
        P[t] = L.find((z) => z[8] === 1) || L.find((z) => z[8] === 0 && !z[4].includes("par an")) || L[0] || null;
      });
      return { k: 1, n: r.n, d: r.d, f: r.f, saisie: q.m, P };
    }
    const prix2 = (v) => typeof v === "number" && v > 0 && v < 500 ? Math.round(v * 100) / 100 : null, u = q.U || {}, U = { S: prix2(u.S), J: prix2(u.J), P: prix2(u.P) };
    const has = U.S != null || U.J != null || U.P != null;
    return { k: 0, x: !!q.x, n: q.m.indexOf(".") > 0 && q.m.indexOf(" ") < 0 ? domaine(q.m) : q.m, d: "", f: has && FAMS.includes(q.f) ? q.f : "", saisie: q.m, U: has ? U : { S: null, J: null, P: null } };
  }
  const fr = (me) => FAMS.includes(me.f);
  function mv(me, t) {
    if (t === "D") {
      const a = mv(me, "S"), b = mv(me, "J");
      return a == null ? b : b == null ? a : Math.min(a, b);
    }
    if (!me.k) return me.U[t];
    const r = me.P[t];
    return r && r[8] === 1 && r[5] != null ? r[5] : null;
  }
  function pos(me, t) {
    const v = mv(me, t);
    if (v == null || !fr(me)) return null;
    const L = refs(me.f, t).filter((r) => !(me.k && r[0] === me.n)).map((r) => r[5]), all = L.concat([v]);
    if (all.length < 2) return { v, n: all.length, m: null };
    const m = med(all);
    return { v, n: all.length, m, d: Math.round((v - m) * 100) / 100, top: v >= Math.max(...L) - 4e-3, bot: v <= Math.min(...L) + 4e-3 };
  }
  function phrases(me) {
    const f = me.f, k = me.k, FR = fr(me), has = ["S", "J", "P"].some((t) => mv(me, t) != null);
    let a = "";
    ["J", "P", "S"].map((t) => [t, pos(me, t)]).filter((x) => x[1] && x[1].m != null).slice(0, 2).forEach(([t, p], i) => {
      const L = t === "S" ? "Pour le site seul" : t === "P" ? "En papier + numérique" : lab("J", f), nul = Math.abs(p.d) < 5e-3;
      const q = p.top && p.d > 0 ? "le plus haut" + (i ? "" : " " + GEN[f]) : p.bot && p.d < 0 ? "le plus bas" + (i ? "" : " " + GEN[f]) : nul ? "au niveau de la médiane" + (i ? "" : " " + GEN[f]) : eur(Math.abs(p.d)) + (p.d > 0 ? " au-dessus de" : " sous") + " la médiane" + (i ? "" : " " + GEN[f]);
      a += (i ? " " : "") + L + (i ? ", il est " : ", son prix est ") + q + ".";
    });
    if (!a) a = !k ? "Ce titre n’est pas encore suivi. Décrivez vos offres : le rapport se calcule tout de suite, face aux offres comparables de votre famille de presse." : !FR ? "Les médias étrangers et la presse professionnelle ne sont pas comparés aux prix français grand public. Le tableau plus bas détaille les offres " + de(me.n) + ", et celles de tout le marché." : "La page d’abonnement n’affiche pas de prix normal comparable : pas de comparaison directe. Les données plus bas situent les titres de la même famille.";
    const b = k && FR ? meil(me.d, "N") : null, m = FR ? mediO(f, "N") : null;
    let o = "";
    if (b && b.av && m && m.n > 1) o = b.av >= m.x ? "Sur le numérique, son offre est la plus forte " + GEN[f] + " : " + pc(b.av) + " la première année." : "Sur le numérique, son offre la plus forte fait économiser " + Math.floor(b.av + 0.5) + " % la première année, contre " + Math.floor(m.m + 0.5) + " % en médiane " + GEN[f] + ".";
    else {
      const F = FR ? f : TOUT, S = suivis(F), n = limites(S).length, qui2 = FR ? PL[f] : "titres français";
      o = n ? n + " " + (n > 1 ? qui2 : FR ? SG[f] : "titre français") + " sur " + S.length + (n > 1 ? " ont" : " a") + " une offre limitée dans le temps en ce moment." : "Aucune offre limitée dans le temps chez les " + S.length + " " + qui2 + " au dernier relevé.";
    }
    return [a, o, has];
  }
  const limites = (S) => S.filter((x) => OP.some((o) => o.st === 1 && o.lim && o.d === x.d));
  const cell = (l, c) => '<td data-l="' + esc(l) + '">' + c + "</td>";
  const I = (t) => t ? "<i>" + esc(t) + "</i>" : "", B = (t, c) => "<em" + (c ? ' class="' + c + '"' : "") + ">" + esc(t) + "</em>";
  function tab(T, L) {
    return '<table class="vt' + T.length + '"><thead><tr>' + T.map((x) => '<th scope="col">' + esc(x) + "</th>").join("") + "</tr></thead><tbody>" + L.map((l) => '<tr><th scope="row"><b>' + esc(l[0]) + "</b>" + I(l[1]) + "</th>" + l.slice(2).map((c, i) => cell(T[i + 1], c)).join("") + "</tr>").join("") + "</tbody></table>";
  }
  function vosPrix(me) {
    const f = me.f, FR = fr(me), k = me.k, L = [];
    const mix = FR && refs(f, "S").length && refs(f, "J").length;
    ["S", "J", "P", "D"].forEach((t) => {
      const Lr = FR ? refs(f, t) : [], p = pos(me, t);
      let v = mv(me, t), r = null, sous = "", prix2, ecart;
      if (t === "D") {
        if (!mix || v == null || !p || p.m == null) return;
        r = k ? mv(me, "S") === v ? me.P.S : me.P.J : null;
        sous = (r ? r[3] + ", comparé" : "L’offre la moins chère, comparée") + " aux offres avec ou sans le " + (f === "Magazines" ? "magazine" : "journal");
        prix2 = B(eur(v));
      } else if (k) {
        r = me.P[t];
        const nd = !r && t !== "P" ? R.find((x) => x[0] === me.n && x[2] === "?") : null;
        if (!r && !nd && !Lr.length) return;
        sous = r ? r[3] + (r[11] === "sans engagement" ? ", sans engagement" : /\d/.test(r[11] || "") ? ", engagement " + r[11] : "") : nd ? nd[3] : "";
        if (nd) {
          prix2 = B("À préciser", "p") + I(cap(nd[4]));
          ecart = I("Nous ne savons pas encore si le " + (f === "Magazines" ? "magazine" : "journal") + " numérique est inclus");
        } else if (!r) {
          prix2 = B("Aucune offre", "p") + I("Rien de ce type sur la page d’abonnement");
          ecart = I("Pas d’offre à comparer");
        } else if (v != null) prix2 = B(eur(v));
        else if (r[5] != null) {
          prix2 = B(eur(r[5]), "p") + I(r[7] ? cap(r[7]) : "Hors médiane");
          ecart = I("Pas de comparaison : " + raison(r[7]));
        } else if (/\d/.test(r[4]) && !r[4].includes("non")) {
          const pp = r[4].split(/ (?=par |les \d)/), sx = [pp[1], r[7]].filter(Boolean).join(", ");
          prix2 = B(pp[0], "p") + I(sx ? cap(sx) : "");
          ecart = I("Pas de prix mensuel à comparer");
        } else {
          prix2 = B("Non affiché", "p") + I(r[6] && r[6] !== "aucun" && r[6] !== "non relevé" ? "Au départ : " + r[6] : "");
          ecart = I("Pas de comparaison sans prix normal");
        }
      } else {
        if (v == null && !Lr.length) return;
        sous = v != null ? "Prix saisi" : "";
        prix2 = v != null ? B(eur(v)) : B("Non saisi", "p");
        if (v == null) ecart = I("Pas de prix à comparer");
      }
      const nom = lab(t, f);
      if (!FR) {
        L.push([nom, sous, prix2]);
        return;
      }
      const mm = p && p.m != null ? p.m : Lr.length ? med(Lr.map((x) => x[5])) : null, n = p && p.m != null ? p.n : Lr.length;
      const mediane = mm == null || p && p.m == null ? I("Aucun autre titre à comparer") : B(eur(mm), "g") + I(nt(n) + (n < 3 ? ", repère fragile" : ""));
      if (!ecart) ecart = !p || p.m == null ? I("Pas de comparaison") : Math.abs(p.d) < 5e-3 ? B("0 €", "v") + I("au prix médian") : B(gap(p.d), "v") + I(p.top && p.d > 0 ? "le plus cher " + GEN[f] : p.bot && p.d < 0 ? "le moins cher " + GEN[f] : p.d > 0 ? "au-dessus de la médiane" : "sous la médiane");
      L.push([nom, sous, prix2, mediane, ecart]);
    });
    if (!L.length) return "";
    return FR ? tab(["Type d’offre", "Prix par mois", "Médiane " + SH[f], "Écart"], L) : tab(["Type d’offre", "Prix"], L);
  }
  function familles(me, t) {
    const mx = t === "P" ? 60 : 20, X = (v2) => Math.min(100, v2 / mx * 100), v = mv(me, t), off = [];
    const fi = (t === "D" ? "Un point par titre, au prix mensuel de son offre numérique la moins chère, avec ou sans le journal. " : "Un point par titre, au prix mensuel de son offre « " + lab(t, me.f).toLowerCase() + " ». ") + (me.k ? v != null ? "Le trait violet marque le prix " + de(me.n) + "." : "Le prix " + de(me.n) + " pour ce type n’est pas affiché : pas de repère." : v != null ? "Le trait violet marque le prix saisi." : "Aucun prix saisi pour ce type : pas de repère.");
    let h = FAMS.map((fm) => {
      const L = pool(t).filter((r) => r[1] === fm && r[5] != null).sort((a, b) => a[5] - b[5]), ok = L.filter((r) => r[8] === 1).map((r) => r[5]), G = [];
      let pts = "";
      L.forEach((r) => {
        const g = G[G.length - 1];
        if (g && Math.min(r[5], mx) - Math.min(g[0][5], mx) < mx * 0.018) g.push(r);
        else G.push([r]);
      });
      G.forEach((g) => g.forEach((r, j) => {
        const col = Math.floor(j / 4), n = Math.min(4, g.length - col * 4), moi = me.k && r[0] === me.n;
        if (r[5] > mx) off.push(r[0] + " " + eur(r[5]));
        pts += '<span class="dot' + (r[8] === 1 ? "" : " h") + (moi ? " me" : "") + '"' + (fm === me.f ? ' title="' + esc(r[0] + ", " + eur(r[5]) + (r[8] === 1 ? "" : " (hors médiane)")) + '"' : "") + ' style="left:calc(' + X(r[5]).toFixed(1) + "% + " + (col - (Math.ceil(g.length / 4) - 1) / 2) * 13 + "px);top:" + (33 + (j % 4 - (n - 1) / 2) * 14).toFixed(1) + 'px"></span>';
      }));
      const stat = ok.length > 1 ? "médiane <strong>" + eur(med(ok)) + "</strong><br>de " + eur(ok[0]) + " à " + eur(ok[ok.length - 1]) : ok.length ? "un seul titre<br>" + eur(ok[0]) : "";
      const sub = (ok.length ? nt(ok.length) : "aucune offre de ce type") + (L.length > ok.length ? ", " + (L.length - ok.length) + " hors médiane" : "");
      return '<div class="fr"><div><strong>' + fm + '</strong><br><span class="sm">' + sub + '</span></div><div class="tr">' + (v != null ? '<i class="vl" style="left:' + X(v).toFixed(2) + '%"></i>' : "") + pts + '</div><div class="d fm">' + stat + "</div></div>";
    }).join("");
    if (v != null) h += '<div class="vo" aria-hidden="true"><span class="vt" style="--x:' + X(v).toFixed(2) + '%">' + esc(me.k ? me.n : "Prix saisi") + ", " + eur(v) + "</span></div>";
    h += '<div class="ax af">' + [0, 1, 2, 3, 4].map((i) => "<span>" + mx / 4 * i + " €</span>").join("") + "</div>";
    return { l: lab(t, me.f), fi, h, off: off.length ? "Hors échelle : " + uniq(off).join(", ") + "." : "" };
  }
  function zoom(me, t) {
    if (!fr(me)) return null;
    const v = mv(me, t), Z = pool(t).filter((r) => r[1] === me.f && r[5] != null).map((r) => ({ n: r[0], m: r[5], o: r[8] === 1, me: me.k && r[0] === me.n, why: r[8] === 1 ? "" : raison(r[7]) }));
    if (!me.k && v != null) Z.push({ n: me.n, m: v, o: true, me: true });
    Z.sort((a, b) => a.m - b.m || (nu(a.n) < nu(b.n) ? -1 : 1));
    const zx = Math.max(...Z.map((z) => z.m), 1), g = {};
    const L = Z.map((z) => "<li" + (z.me ? ' class="me"' : "") + "><span>" + esc(z.n) + (z.o ? "" : " (hors médiane)") + '</span><span><i class="b" style="width:' + (z.m / zx * 100).toFixed(1) + "%" + (z.o || z.me ? "" : ";background:var(--l)") + '"></i></span><em>' + eur(z.m) + "</em></li>");
    Z.forEach((z) => {
      if (!z.o && !z.me) (g[z.why] = g[z.why] || []).push(z.n);
    });
    const parts = Object.keys(g).map((w) => et(g[w]) + " : " + w);
    let zn = parts.length ? "Hors médiane : " + parts.join(" ; ") + "." : "";
    const own = me.k && t !== "D" ? me.P[t] : null;
    if (own && own[8] !== 1 && own[5] == null) zn += (zn ? " " : "") + "L’offre " + de(me.n) + " n’a pas de prix mensuel comparable : elle n’apparaît pas ici.";
    return { L, moi: Z.findIndex((z) => z.me), zn, fam: SH[me.f] };
  }
  function lignesPrix(me, q) {
    const s = flat(q.q || ""), ty = TYF[q.ty] || "", F = q.fam || TOUT;
    const L = R.filter((r) => (F === TOUT || r[1] === F) && (!ty || ty.includes(r[2])) && (!s || flat(r[0]).includes(s) || (r[9] || "").includes(s)));
    if (me.k) L.sort((a, b) => (b[0] === me.n) - (a[0] === me.n));
    return L;
  }
  const trPrix = (me, L, d, n) => L.slice(d, d + n).map((r, j) => {
    const i = d + j, c = (me.k && r[0] === me.n ? "me " : "") + (i && L[i - 1][0] === r[0] ? "su" : "");
    return '<tr role="row"' + (c ? ' class="' + c.trim() + '"' : "") + '><th scope="row" role="rowheader">' + esc(r[0]) + '</th><td role="cell" class="d">' + esc(r[1]) + '</td><td role="cell"><span class="ty ' + (r[2] === "?" ? "q" : r[2]) + '">' + SHORT[r[2]] + '</span></td><td role="cell">' + esc(r[3]) + '</td><td role="cell">' + (r[10] && /^https?:/.test(r[10]) ? '<a href="' + esc(r[10]) + '" target="_blank" rel="noopener nofollow">' + esc(r[4]) + "</a>" : esc(r[4])) + '</td><td role="cell">' + (r[5] == null ? "" : eur(r[5])) + '</td><td role="cell"' + (/\d/.test(r[6]) ? "" : ' class="nl"') + ">" + esc(r[6]) + '</td><td role="cell" class="d">' + esc(r[7]) + "</td></tr>";
  });
  function lignesOffres(me, q) {
    const s = flat(q.q || ""), F = q.fam || TOUT, xp = q.xp || "E", xn = q.xn || "T";
    const L = OP.filter((o) => (xp === "T" || xp === "E" === (o.st === 1)) && (F === TOUT || o.f === F) && (xn === "T" || !!o.lim === (xn === "L")) && (!s || flat(o.n + " " + o.d + " " + o.nom + " " + o.occ).includes(s)));
    if (me.k) L.sort((a, b) => (b.d === me.d) - (a.d === me.d));
    return L;
  }
  const quand = (o) => {
    const a = o.deb, b = o.vu;
    return (o.st === 1 ? a === b ? "Vue le " + dc(b) : "Depuis le " + dc(a) : a === b ? "Vue le " + dc(b) : "Du " + dc(a, a.slice(0, 4) !== b.slice(0, 4)) + " au " + dc(b)) + (o.fin ? ", fin annoncée le " + dc(o.fin) : "") + (o.st === 2 ? ", pas encore revérifiée" : "");
  };
  const trOffres = (me, L, d, n) => L.slice(d, d + n).map((o) => {
    const m = me.k && o.d === me.d, av = o.L ? o.L.map((z) => z[3] || 0) : [o.av || 0], x = Math.max(...av), i = Math.min(...av.filter((v) => v), x), k = o.L ? o.L.length : 0;
    const c = o.L ? o.L.slice(0, 4).map((z) => '<span class="fi">' + (/bandeau|^Toutes formules/.test(z[0]) ? "" : "<strong>" + esc(z[0]) + "</strong> : ") + esc(z[2]) + "</span>").join("") + (k > 4 ? '<span class="fi d">et ' + (k - 4) + (k > 5 ? " autres formules" : " autre formule") + "</span>" : "") : esc(o.res);
    const u = o.L ? OM[o.d][2] : "";
    return '<tr role="row"' + (m ? ' class="me"' : "") + '><th scope="row" role="rowheader">' + (u && /^https/.test(u) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener nofollow">' + esc(o.n) + "</a>" : esc(o.n)) + '</th><td role="cell" class="d">' + esc(o.f) + '</td><td role="cell">' + (o.nom ? esc(o.nom) : '<span class="d">' + (o.occ ? esc(o.occ) : "Sans nom affiché") + "</span>") + '</td><td role="cell">' + c + (o.cond ? '<span class="fi d">Condition affichée : ' + esc(bas(o.cond)) + "</span>" : "") + '</td><td role="cell">' + (x ? (i < x ? "jusqu’à " : "") + pc(x) : '<span class="d">non calculé</span>') + '</td><td role="cell" class="d">' + quand(o) + "</td></tr>";
  });
  const page = (q) => Math.max(0, Math.min(200, Math.floor(+q.p || 0)));
  const prix = (me, q) => {
    const L = lignesPrix(me, q), d = page(q) * PAGE;
    return { n: L.length, L: trPrix(me, L, d, PAGE) };
  };
  const operations = (me, q) => {
    const L = lignesOffres(me, q), d = page(q) * PAGE;
    return { n: L.length, L: trOffres(me, L, d, PAGE) };
  };
  function pdf(me) {
    const F = fr(me), a = lignesPrix(me, {}).filter((r) => F ? r[1] === me.f : me.k && r[0] === me.n), b = lignesOffres(me, {}).filter((o) => F ? o.f === me.f : me.k && o.d === me.d);
    return { P: trPrix(me, a, 0, 999), O: trOffres(me, b, 0, 999) };
  }
  function histoire(n) {
    const h = Object.hasOwn(H, n) ? H[n] : null;
    if (!h) return null;
    const e = h[h.length - 1][1], r = R.find((x) => x[0] === n && x[8] === 1 && x[5] != null && Math.abs(x[5] - e) < 0.01 && "SJP".includes(x[2]));
    return { h, ty: r ? lab(r[2], r[1]).toLowerCase() : "" };
  }
  function choix(me) {
    const s = [];
    if (H[me.n]) s.push(me.n);
    Object.keys(H).filter((n) => n !== me.n && TT.some((x) => x.n === n && x.f === me.f)).sort((a, b) => H[a][0][0] < H[b][0][0] ? -1 : 1).slice(0, s.length ? 2 : 3).forEach((n) => s.push(n));
    if (s.length < 2) ["Le Monde", "Midi Libre"].forEach((n) => {
      if (H[n] && !s.includes(n)) s.push(n);
    });
    return s;
  }
  function vosOffres(me) {
    const FR = fr(me), f = FR ? me.f : TOUT, S = suivis(f), ln = limites(S), qui2 = FR ? PL[f] : "titres français", L = [];
    const Tm = "Médiane " + (FR ? SH[f] : "des titres français");
    ["N", "P"].forEach((g) => {
      const m = mediO(f, g), nom = g === "N" ? "Numérique" : "Papier + numérique", mediane = m ? B(pc(m.m), "g") + I(nt(m.n) + (m.n < 3 ? ", repère fragile" : "")) : I("Aucune offre chiffrée");
      if (!me.k) {
        L.push([nom, "Pour un nouvel abonné, la première année", mediane, m ? B(pc(m.x), "v") : I("Aucune offre chiffrée")]);
        return;
      }
      const b = meil(me.d, g);
      let q = null;
      if (!b && g === "N") OP.forEach((o) => {
        if (o.st === 1 && o.d === me.d) o.L.forEach((z2) => {
          if ("?*".includes(z2[1]) && (!q || (z2[3] || 0) > (q.av || 0))) q = { av: z2[3], t: z2[2], f: z2[0], o };
        });
      });
      const z = b || q;
      let av, ps;
      if (!z) {
        av = B("Aucune offre", "p") + I("Pas d’avantage affiché sur la page d’abonnement");
        ps = I("Pas d’offre à comparer");
      } else {
        av = z.av ? B(pc(z.av)) : B("Non calculé", "p") + I("Durée ou prix normal non affiché");
        ps = !z.av ? I("Pas de comparaison sans avantage chiffré") : q && !b ? I("Type de l’offre à préciser : pas de comparaison") : !FR ? I("À titre indicatif, hors comparaison française") : !m ? I("Aucun autre titre à comparer") : "<b>" + (m.n > 1 && z.av >= m.x ? "L’avantage le plus fort " + GEN[f] : z.av > m.m + 0.5 ? "Au-dessus de la médiane" : z.av < m.m - 0.5 ? "En dessous de la médiane" : "Au niveau de la médiane") + "</b>";
      }
      L.push([nom, z ? z.f + " : " + z.t + cond(z.o) : "", av, mediane, ps]);
    });
    const T = me.k ? ["Type d’abonnement", "Avantage la 1re année", Tm, "Position"] : ["Type d’abonnement", Tm, "La plus forte"];
    const n = ln.length, mi = me.k ? OP.filter((o) => o.st === 1 && o.lim && o.d === me.d) : [];
    let p = n ? "**" + n + " " + (n > 1 ? qui2 : FR ? SG[f] : "titre français") + " sur " + S.length + "**" + (n > 1 ? " ont" : " a") + " une offre limitée dans le temps en ce moment." : "Aucune offre limitée dans le temps chez les " + S.length + " " + qui2 + " au dernier relevé.";
    if (me.k) p += mi.length === 1 ? " Celle " + de(me.n) + (mi[0].nom ? ", **" + mi[0].nom + "**," : "") + " est vue depuis le " + dl(mi[0].deb) + (mi[0].fin ? ", fin annoncée le " + dl(mi[0].fin) : "") + "." : mi.length ? " Celles " + de(me.n) + " : " + et(mi.map((o) => (o.nom ? "**" + o.nom + "**" : "une offre sans nom affiché") + ", vue depuis le " + dl(o.deb))) + "." : " Nous n’en avons pas vu chez " + me.n + ".";
    return { t: "Les offres commerciales du moment", h: tab(T, L), p: gras(p) };
  }
  function qui(me, f, g) {
    const Z = rang(f, g), mx = Math.max(...Z.map((z) => z.b.av || 0), 50);
    Z.sort((a, b) => (b.b.av || 0) - (a.b.av || 0) || (nu(a.x.n) < nu(b.x.n) ? -1 : 1));
    const L = Z.map((z) => {
      const b = z.b, m = me.k && z.x.d === me.d;
      return '<li class="' + (m ? "me " : "") + (b.av ? "" : "nc") + '"><span>' + esc(z.x.n) + '</span><span aria-hidden="true">' + (b.av ? '<i class="ba' + (b.o.lim ? " l" : "") + '" style="width:' + Math.max(1.5, b.av / mx * 100).toFixed(1) + '%"></i>' : "") + "</span><b>" + (b.av ? pc(b.av) : "non calculé") + "</b><span>" + esc(cap(b.t)) + '<em class="d">' + esc((b.o.nom ? ", " + b.o.nom : b.o.lim ? ", offre limitée dans le temps" : "") + cond(b.o)) + "</em></span></li>";
    });
    const sans = suivis(f).filter((x) => !Z.some((z) => z.x === x)).map((x) => x.n);
    return { L, on: (Z.some((z) => !z.b.av) ? "Non calculé : la page n’affiche pas la durée de l’avantage ou le prix normal. " : "") + (sans.length ? "Pas d’offre " + GR[g].p + " au dernier relevé : " + et(sans) + "." : "") };
  }
  function retient(me) {
    const A = [], f = me.f;
    if (fr(me)) {
      ["J", "S", "P"].forEach((t) => {
        const L = refs(f, t);
        if (L.length < 2) return;
        const v = L.map((r) => r[5]), a = Math.min(...v), b = Math.max(...v), na = L.filter((r) => Math.abs(r[5] - a) < 5e-3).map((r) => r[0]), nb = L.filter((r) => Math.abs(r[5] - b) < 5e-3).map((r) => r[0]);
        const p = pos(me, t), Lb = t === "S" ? "Pour le site seul" : t === "P" ? "En papier + numérique" : lab("J", f);
        A.push(Lb + ", les " + L.length + " " + PL[f] + " relevés vont de **" + eur(a) + "** (" + noms(na) + ") à **" + eur(b) + "** (" + noms(nb) + ")" + (p && p.m != null && !me.k ? ". Le prix saisi, " + eur(p.v) + ", est **" + (Math.abs(p.d) < 5e-3 ? "au prix médian" : eur(Math.abs(p.d)) + (p.d > 0 ? " au-dessus de" : " sous") + " la médiane") + "**." : "."));
      });
      const G = [];
      TT.forEach((x) => {
        if (x.f !== f) return;
        const s = R.find((r) => r[0] === x.n && r[2] === "S" && r[8] === 1), j = R.find((r) => r[0] === x.n && r[2] === "J" && r[8] === 1);
        if (s && j && !(me.k && x.n === me.n)) G.push(Math.round((j[5] - s[5]) * 100) / 100);
      });
      if (G.length > 1) {
        G.sort((a, b) => a - b);
        const ms = mv(me, "S"), mj = mv(me, "J");
        A.push("Chez les " + G.length + " autres " + PL[f] + " qui vendent les deux, le " + (f === "Magazines" ? "magazine" : "journal") + " numérique coûte **" + (G[0] === G[G.length - 1] ? eur(G[0]) : "de " + eur(G[0]) + " à " + eur(G[G.length - 1])) + " de plus par mois** que le site seul" + (G[0] === G[G.length - 1] ? "." : " (médiane " + eur(med(G)) + ").") + (ms != null && mj != null ? (me.k ? " Chez " + me.n + ", l’écart est de **" : " Avec les prix saisis, l’écart est de **") + eur(Math.round((mj - ms) * 100) / 100) + "**." : ""));
      }
      const T2 = {};
      R.forEach((r) => {
        if (r[1] === f && r[8] === 1) (T2[r[0]] = T2[r[0]] || []).push(r);
      });
      const tn = Object.keys(T2), la = tn.filter((n) => T2[n].some((r) => r[6] !== "aucun" && r[6] !== "non relevé")).length;
      if (la) A.push("**" + la + " " + (la > 1 ? PL[f] : SG[f]) + " sur " + tn.length + "** " + (la > 1 ? "proposent" : "propose") + " une période d’essai, à prix réduit ou gratuite." + (me.k && me.P.J && me.P.J[8] === 1 && me.P.J[6] !== "non relevé" ? me.P.J[6] === "aucun" ? " Nous n’en avons pas vu chez " + me.n + "." : " Celle " + de(me.n) + " : **" + me.P.J[6] + "**." : ""));
    }
    (E.ret || []).forEach((x) => A.push(x));
    return A.slice(0, 5).map(gras);
  }
  function retientOffres(me) {
    const A = [], FR = fr(me), f = FR ? me.f : TOUT, Q = FR ? PL[f] : "titres français", S = suivis(f), un1 = FR ? SG[f] : "titre français";
    const ln = limites(S).length, l = mediO(f, "N", 1), c = mediO(f, "N", 0);
    if (ln) A.push("**" + ln + " " + (ln > 1 ? Q : un1) + " sur " + S.length + "**" + (ln > 1 ? " ont" : " a") + " une offre limitée dans le temps" + (l && c && l.n > 1 ? ". Sur le numérique, elle fait économiser **" + Math.floor(l.m + 0.5) + " %** la première année en médiane, contre **" + Math.floor(c.m + 0.5) + " %** pour les autres offres de départ." : "."));
    else A.push("Aucune offre limitée dans le temps chez les " + S.length + " " + Q + " au dernier relevé.");
    ["N", "P"].forEach((g) => {
      const Z = rang(f, g).filter((z) => z.b.av).sort((a, b) => b.b.av - a.b.av);
      if (!Z.length) return;
      const x = Z[0].b.av, T = Z.filter((z) => z.b.av === x);
      A.push((g === "N" ? "L’offre numérique la plus forte" : "En papier + numérique, l’offre la plus forte") + " : **" + pc(x) + " la première année, chez " + noms(T.map((z) => z.x.n)) + "**" + (T.length === 1 ? " (" + T[0].b.t + ")" : "") + ".");
    });
    const pa = [], un = S.filter((x) => {
      let ok = false;
      OP.forEach((o) => {
        if (o.st === 1 && o.d === x.d) o.L.forEach((z) => {
          if ("SJ".includes(z[1]) && /^(0,99|1|1,99)\u00a0€ (le 1er mois|par mois pendant 2 mois|pendant 2 mois)/.test(z[2])) {
            ok = true;
            if (z[3]) pa.push(z[3]);
          }
        });
      });
      return ok;
    }).length;
    if (un > 1 && pa.length) {
      const p0 = Math.min(...pa), p1 = Math.max(...pa);
      A.push("**" + un + " " + Q + " sur " + S.length + "** proposent un essai d’un ou deux mois à moins de 2 €. Sur la première année, cela fait **" + (p0 === p1 ? p0 : p0 + " à " + p1) + " % d’économie**.");
    }
    const pl = S.filter((x) => OP.some((o) => o.st === 1 && o.d === x.d && o.L.some((z) => z.length > 4)));
    if (pl.length) A.push("**" + pl.length + " " + (pl.length > 1 ? Q : un1) + "** " + (pl.length > 1 ? "ajoutent" : "ajoute") + " un cadeau, des mois offerts ou un autre abonnement : " + noms(pl.map((x) => x.n)) + ".");
    return A.slice(0, 5).map(gras);
  }
  function marche() {
    let h = "", dm = "";
    FAMS.forEach((fm) => ["S", "J", "P"].forEach((t) => {
      const v = refs(fm, t).map((r) => r[5]).sort((a, b) => a - b);
      if (!v.length) return;
      h += "<tr" + (fm === dm ? ' class="su"' : "") + '><th scope="row">' + fm + "</th><td>" + (fm === "Pure players" && t === "S" ? "Site et appli" : lab(t, fm)) + '</td><td class="nb"><strong>' + eur(med(v)) + "</strong></td><td>" + eur(v[0]) + " à " + eur(v[v.length - 1]) + '</td><td class="d">' + v.length + (v.length < 3 ? ", repère fragile" : "") + "</td></tr>";
      dm = fm;
    }));
    return h;
  }
  function rapport(q) {
    const me = media(q), [p1, p2, has] = phrases(me), vide = !me.k && !has, FR = fr(me), T = ["S", "J", "P", "D"];
    const D = { k: me.k, n: me.n, d: me.d, f: me.f, FR, vide, p1, p2, of: FR ? me.f : TOUT, off: vosOffres(me), qui: {}, reto: retientOffres(me), date: E.date };
    ["N", "P"].forEach((g) => {
      D.qui[g] = qui(me, D.of, g);
    });
    D.xb = operations(me, {});
    D.fams = [TOUT].concat(FAMS, ["Presse pro", "International"].filter((x) => R.some((r) => r[1] === x)));
    D.xfams = [TOUT].concat(FAMS, ["Presse pro", "International"]).filter((x, i) => !i || OP.some((o) => o.f === x));
    if (vide) {
      D.mkt = marche();
      return D;
    }
    D.vos = vosPrix(me);
    D.t = mv(me, "J") != null ? "J" : mv(me, "S") != null ? "S" : mv(me, "P") != null ? "P" : "J";
    D.fam = {};
    D.zoom = FR ? {} : null;
    T.forEach((t) => {
      D.fam[t] = familles(me, t);
      if (FR) D.zoom[t] = zoom(me, t);
    });
    D.tb = prix(me, {});
    D.sel = choix(me);
    D.H = {};
    D.sel.forEach((n) => {
      D.H[n] = histoire(n);
    });
    D.noms = Object.keys(H).sort((a, b) => nu(a) < nu(b) ? -1 : 1);
    D.ret = retient(me);
    return D;
  }
  return { trouve, media, rapport, prix, operations, qui, pdf, histoire, FAMS, TOUT, n: TT.length, TT };
}

// observatoire.src.mjs
var LIMITES = {
  jours: 30,
  // durée pendant laquelle un rapport peut être rouvert sans redonner son adresse
  mail: { r: 30, l: 400 },
  // par adresse e-mail et par jour : rapports, lignes de détail
  ip: { r: 80, l: 1200 }
  // par connexion et par jour
};
var PAGE2 = "https://www.readr.agency/observatoire-prix-abonnement";
var ORIGINES = ["https://www.readr.agency", "https://readr.agency", "https://oboe-pelican-t2pb.squarespace.com"];
var ROBOTS = /curl|wget|python|scrapy|httpclient|http-client|java\/|go-http|node-fetch|undici|axios|okhttp|libwww|headless|phantom|puppeteer|playwright|selenium|bot\b|crawler|spider/i;
var FRAIS = 10 * 60 * 1e3;
var secret = () => process.env.SHEET_WEBHOOK_URL || "";
var derive = (nom) => Buffer.from(crypto.hkdfSync("sha256", secret(), "readr-observatoire", nom, 32));
var DER = Buffer.from("302e020100300506032b656e04220420", "hex");
var SPKI = Buffer.from("302a300506032b656e032100", "hex");
var clePrivee = () => crypto.createPrivateKey({ key: Buffer.concat([DER, derive("cle-page")]), format: "der", type: "pkcs8" });
var publique = (k) => crypto.createPublicKey(k).export({ format: "der", type: "spki" }).subarray(-32);
function ouvre(b64) {
  const b = Buffer.from(b64.replace(/\s+/g, ""), "base64");
  if (b[0] !== 1 || b.length < 80) throw new Error("format inconnu");
  const eph = b.subarray(1, 33), iv = b.subarray(33, 45), tag = b.subarray(45, 61), k = clePrivee();
  const z = crypto.diffieHellman({ privateKey: k, publicKey: crypto.createPublicKey({ key: Buffer.concat([SPKI, eph]), format: "der", type: "spki" }) });
  const cle = Buffer.from(crypto.hkdfSync("sha256", z, Buffer.concat([eph, publique(k)]), "readr-observatoire-page", 32));
  const d = crypto.createDecipheriv("aes-256-gcm", cle, iv);
  d.setAuthTag(tag);
  return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(61)), d.final()]), { maxOutputLength: 2e7 }).toString("utf8"));
}
var empreinte = (t) => crypto.createHash("sha256").update(t.replace(/\s+/g, "")).digest("hex").slice(0, 12);
var garde = null;
var enCours = null;
var magasin = () => {
  try {
    return getStore({ name: "observatoire", consistency: "strong" });
  } catch (e) {
    return null;
  }
};
async function litPage() {
  const r = await fetch(PAGE2 + "?donnees=" + Date.now(), { headers: { "user-agent": "Readr-Observatoire/1.0 (+https://www.readr.agency)", accept: "text/html" }, signal: AbortSignal.timeout(8e3) });
  if (!r.ok) throw new Error("page " + r.status);
  const m = /<script[^>]*id="obs-d"[^>]*>([^<]+)<\/script>/.exec(await r.text());
  if (!m) throw new Error("page sans données");
  return m[1];
}
function installe(t, source) {
  const v = empreinte(t);
  if (!garde || garde.v !== v) {
    const E = ouvre(t);
    garde = { v, E, M: moteur(E) };
  }
  garde.t = Date.now();
  garde.source = source;
  return garde;
}
async function donnees(force) {
  if (garde && !force && Date.now() - garde.t < FRAIS) return garde;
  if (!enCours) enCours = (async () => {
    const st = magasin();
    try {
      const t = await litPage(), av = garde && garde.v, g = installe(t, "page");
      if (st && av !== g.v) await st.set("donnees", t).catch(() => {
      });
      return g;
    } catch (e) {
      console.error("observatoire, lecture de la page :", e.message);
      if (garde) {
        garde.t = Date.now() - FRAIS + 6e4;
        return garde;
      }
      const t = st && await st.get("donnees").catch(() => null);
      if (!t) throw e;
      const g = installe(t, "copie");
      g.t = Date.now() - FRAIS + 6e4;
      return g;
    }
  })().finally(() => {
    enCours = null;
  });
  return enCours;
}
var sceau = (t, n = 22) => crypto.createHmac("sha256", derive("sceau")).update(t).digest("base64url").slice(0, n);
var jour = () => (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
var memoire = /* @__PURE__ */ new Map();
var purge = "";
async function ajoute(cle, lim, r, l) {
  if (memoire.size > 5e3) memoire.clear();
  let m = memoire.get(cle);
  if (!m) memoire.set(cle, m = { r: 0, l: 0 });
  m.r += r;
  m.l += l;
  const trop = (x) => x.r > lim.r || x.l > lim.l, rend = () => {
    m.r -= r;
    m.l -= l;
    return false;
  };
  if (trop(m)) return rend();
  const st = magasin();
  if (!st) return true;
  for (let i = 0; i < 5; i++) {
    let a, w;
    try {
      a = await st.getWithMetadata(cle, { type: "json" });
    } catch (e) {
      return true;
    }
    const b = a?.data || { r: 0, l: 0 }, x = { r: Math.max(b.r + r, m.r), l: Math.max(b.l + l, m.l) };
    if (trop(x)) return rend();
    try {
      w = await st.setJSON(cle, x, a?.etag ? { onlyIfMatch: a.etag } : a ? {} : { onlyIfNew: true });
    } catch (e) {
      return true;
    }
    if (w.modified !== false) {
      m.r = Math.max(m.r, x.r);
      m.l = Math.max(m.l, x.l);
      return true;
    }
    await new Promise((f) => setTimeout(f, 30 + Math.random() * 120));
  }
  return rend();
}
async function compte(mail, ip, r, l) {
  const j = jour(), a = await Promise.all([ajoute(`q/${j}/m/${mail}`, LIMITES.mail, r, l), ajoute(`q/${j}/i/${sceau(j + ip)}`, LIMITES.ip, r, l)]);
  return a[0] && a[1];
}
async function nettoie() {
  const j = jour();
  if (purge === j) return;
  purge = j;
  const st = magasin();
  if (!st) return;
  try {
    const { blobs } = await st.list({ prefix: "q/" });
    for (const b of blobs.slice(0, 200)) if (!b.key.startsWith(`q/${j}/`)) await st.delete(b.key);
  } catch (e) {
  }
}
var scelle = (mail) => {
  const c = Buffer.from(JSON.stringify([mail, Math.floor(Date.now() / 1e3) + LIMITES.jours * 86400])).toString("base64url");
  return c + "." + sceau("jeton" + c, 43);
};
function lit(j) {
  const [c, s] = String(j || "").split(".");
  if (!c || !s) return null;
  const b = Buffer.from(sceau("jeton" + c, 43)), a = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const [m, x] = JSON.parse(Buffer.from(c, "base64url"));
    return x * 1e3 > Date.now() ? m : null;
  } catch (e) {
    return null;
  }
}
async function domaineOk(mail) {
  const d = mail.split("@")[1];
  const delai = new Promise((f) => setTimeout(() => f(true), 2500));
  const test = (async () => {
    try {
      const m = await dns.resolveMx(d);
      return m.some((x) => x.exchange && x.exchange !== ".");
    } catch (e) {
      if (e.code !== "ENOTFOUND" && e.code !== "ENODATA") return true;
    }
    try {
      return (await dns.resolve4(d)).length > 0;
    } catch (e) {
      return e.code !== "ENOTFOUND" && e.code !== "ENODATA";
    }
  })();
  return Promise.race([test, delai]);
}
async function lead(mail, saisie, r) {
  const d = domaine(saisie);
  const x = await fetch(secret(), { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(2e4), body: JSON.stringify({
    email: mail,
    url: r ? r.d : d.includes(".") ? d : "",
    site: saisie,
    theme: "Observatoire des prix" + (r ? "" : ", média hors relevé"),
    scoreCitabilite: "",
    scoreAudience: "",
    scoreAio: "",
    scoreLlm: "",
    pagesLues: 0,
    robotsBloques: "",
    robotsTotal: "",
    consent: "oui"
  }) });
  if (!x.ok) throw new Error("feuille " + x.status);
}
var FIN = "Vous avez atteint la limite de consultation du jour. Elle repart à zéro demain matin.";
var txt = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
async function observatoire(req, context) {
  const org = req.headers.get("origin") || "", H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "origin", "x-robots-tag": "noindex" };
  if (ORIGINES.includes(org)) H["access-control-allow-origin"] = org;
  const rep = (s, o2) => new Response(JSON.stringify(o2), { status: s, headers: H }), non = (s, err, c) => rep(s, { err, c });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...H, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" } });
  if (!secret()) return non(503, "Service indisponible.");
  if (req.method === "GET") {
    H["access-control-allow-origin"] = "*";
    const o2 = { cle: publique(clePrivee()).toString("base64") };
    try {
      const f = new URL(req.url).searchParams.has("relire") && (!garde || Date.now() - garde.t > 15e3), g2 = await donnees(f);
      Object.assign(o2, { date: g2.E.date, offres: g2.E.O.date, medias: g2.M.n, empreinte: g2.v, source: g2.source });
    } catch (e) {
      o2.err = e.message;
    }
    return rep(200, o2);
  }
  if (req.method !== "POST") return non(405, "Demande refusée.");
  const ua = req.headers.get("user-agent") || "";
  if (!ORIGINES.includes(org) || ua.length < 20 || ROBOTS.test(ua)) return non(403, "Demande refusée.");
  let q;
  try {
    const t = await req.text();
    if (t.length > 4e3) throw 0;
    q = JSON.parse(t);
    if (!q || typeof q !== "object") throw 0;
  } catch (e) {
    return non(400, "Demande illisible.");
  }
  const m = txt(q.m, 80).trim(), ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "?";
  if (!m) return non(400, "Indiquez votre média : son nom ou son adresse.", "m");
  let mail = lit(q.j), adresse = "";
  if (!mail) {
    if (q.a !== "rapport" || !q.e) return non(401, "Votre rapport a expiré. Redemandez-le avec votre adresse.", "j");
    adresse = txt(q.e, 200).trim();
    if (q.s || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(adresse)) return non(400, "Vérifiez votre adresse email.", "e");
    if (q.ok !== true) return non(400, "Cochez la case pour que nous puissions enregistrer votre adresse.", "ok");
    if (!await domaineOk(adresse)) return non(400, "Vérifiez votre adresse email : ce domaine ne reçoit pas de courrier.", "e");
    mail = sceau("mail" + adresse.toLowerCase());
  }
  let g;
  try {
    g = await donnees();
  } catch (e) {
    return non(503, "Le rapport ne peut pas être préparé pour le moment. Réessayez dans quelques minutes.", "d");
  }
  const M = g.M, me = M.media({ m, x: q.x === 1, U: q.U, f: txt(q.f, 40) }), nb = (v) => Number.isFinite(+v) ? +v : 0;
  let o, r = 0, l = 0;
  if (q.a === "rapport") {
    o = M.rapport({ m, x: q.x === 1, U: q.U, f: txt(q.f, 40) });
    r = 1;
  } else if (q.a === "prix") {
    o = M.prix(me, { fam: txt(q.fam, 40), ty: txt(q.ty, 40), q: txt(q.q, 60), p: nb(q.p) });
    l = o.L.length;
  } else if (q.a === "offres") {
    o = M.operations(me, { xp: txt(q.xp, 1), xn: txt(q.xn, 1), fam: txt(q.fam, 40), q: txt(q.q, 60), p: nb(q.p) });
    l = o.L.length;
  } else if (q.a === "qui") {
    const f = M.FAMS.includes(q.of) ? q.of : M.TOUT;
    o = { N: M.qui(me, f, "N"), P: M.qui(me, f, "P") };
    l = o.N.L.length + o.P.L.length;
  } else if (q.a === "histoire") {
    o = M.histoire(txt(q.n, 80));
    if (!o) return non(404, "Titre sans historique.");
    l = o.h.length;
  } else if (q.a === "pdf") {
    o = M.pdf(me);
    l = o.P.length + o.O.length;
  } else return non(400, "Demande inconnue.");
  if ((r || l) && !await compte(mail, ip, r, l)) return non(429, FIN, "l");
  if (adresse) {
    const e = lead(adresse, m, me.k ? me : null).catch((x) => console.error("observatoire, enregistrement :", x.message));
    if (context?.waitUntil) {
      context.waitUntil(e);
      context.waitUntil(nettoie());
    } else await e;
    o.j = scelle(mail);
  }
  o.ok = 1;
  return rep(200, o);
}

export default observatoire;
export const config = {
  path: "/api/observatoire",
  rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
