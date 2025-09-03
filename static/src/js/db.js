odoo.define('pos_idb_patch.indexeddb', function (require) {
    'use strict';

    // Odoo 10 modules
    var PosDB = require('point_of_sale.DB');
    var Mutex = require('web.Mutex');

    // Optional perf flag (toggle from console if needed)
    var DEBUG_IDB_PERFORMANCE = false;

    PosDB.include({

        // Database name used for IndexedDB
        name: 'pos_idb',

        init: function (options) {
            this._super.apply(this, arguments);

            // === IndexedDB state ===
            this.idb = undefined;            // Handle to IndexedDB connection
            this.idb_mutex = new Mutex();    // Serialize calls to avoid collisions
        },

        // Load full cache from IndexedDB once UUID is set
        set_uuid: function (uuid) {
            this._super.apply(this, arguments);
            this.idb_get_all_values().done(idbcache => {
                this.cache = idbcache;
            });
        },

        // Hook: every save to localStorage is also backed up in IndexedDB
        save: function (store, data) {
            this._super.apply(this, arguments);
            this.idb_set_key_val(store, data);
        },

        /*  ==========================
            IndexedDB implementation
            ========================== */

        idb_open_database: function () {
            var def = $.Deferred();
            var start = performance.now();

            // DB per PosDB.name
            var openRequest = indexedDB.open(String(this.name), 1);

            openRequest.onerror = function () {
                def.reject(openRequest.error);
            };
            openRequest.onsuccess = (event) => {
                this.idb = event.target.result;
                def.resolve(this.idb);
            };
            openRequest.onupgradeneeded = (event) => {
                this.idb = event.target.result;
                if (!this.idb.objectStoreNames.contains('keyval_store')) {
                    this.idb.createObjectStore('keyval_store');
                }
            };

            def.done(function () {
                var end = performance.now();
                var ms = end - start;
                if (DEBUG_IDB_PERFORMANCE) {
                    console.log('IDB initialized in: ' + ms + ' ms');
                }
            });

            return def.promise();
        },

        idb_set_key_val: function (key, val) {
            var def = $.Deferred();
            var self = this;

            var start;
            this.idb_mutex.exec(function () {
                var m_def = $.Deferred();
                start = performance.now();

                var openPromise = self.idb
                    ? $.Deferred().resolve(self.idb).promise()
                    : self.idb_open_database();

                openPromise.then(function (database) {
                    self.idb = database;
                    var tx = self.idb.transaction('keyval_store', 'readwrite', { durability: 'strict' });
                    tx.objectStore('keyval_store').put(val, key);
                    tx.oncomplete = function () { def.resolve(); };
                    tx.onerror = function () { def.reject(tx.error); };
                });

                def.done(function () {
                    var end = performance.now();
                    var ms = end - start;
                    if (DEBUG_IDB_PERFORMANCE) {
                        console.log('Data written to IDB in: ' + ms + ' ms');
                    }
                }).fail(function (err) {
                    console.warn('IndexedDB TX Error:', err);
                }).always(function () {
                    m_def.resolve();
                });

                return m_def;
            });

            return def.promise();
        },

        idb_get_key_val: function (key) {
            var def = $.Deferred();
            var self = this;

            var openPromise = self.idb
                ? $.Deferred().resolve(self.idb).promise()
                : self.idb_open_database();

            openPromise.then(function (database) {
                self.idb = database;
                var tx = self.idb.transaction('keyval_store');
                var request = tx.objectStore('keyval_store').get(key);
                request.onsuccess = function () { def.resolve(request.result); };
                request.onerror = function () { def.reject(request.error); };
            });

            return def.promise();
        },

        idb_delete_key: function (key) {
            var def = $.Deferred();
            var self = this;

            var openPromise = self.idb
                ? $.Deferred().resolve(self.idb).promise()
                : self.idb_open_database();

            openPromise.then(function (database) {
                self.idb = database;
                var tx = self.idb.transaction('keyval_store', 'readwrite', { durability: 'strict' });
                tx.objectStore('keyval_store').delete(key);
                tx.oncomplete = function () { def.resolve(); };
                tx.onerror = function () { def.reject(tx.error); };
            });

            return def.promise();
        },

        idb_get_all_values: function () {
            var def = $.Deferred();
            var self = this;

            var openPromise = self.idb
                ? $.Deferred().resolve(self.idb).promise()
                : self.idb_open_database();

            openPromise.then(function (database) {
                self.idb = database;
                var tx = self.idb.transaction('keyval_store');
                var request = tx.objectStore('keyval_store').openCursor();
                var values = {};
                request.onsuccess = function (event) {
                    var cursor = event.target.result;
                    if (cursor) {
                        values[cursor.key] = cursor.value;
                        cursor.continue();
                    } else {
                        def.resolve(values);
                    }
                };
                request.onerror = function () { def.reject(request.error); };
            });

            return def.promise();
        },
    });
});
