//
// Data structures for Director (Actor Scripting Language)
//

/*jslint global, long, bitwise */

let log = function log(/*...args*/) {
    return undefined;
};

let warn = function warn(...args) {
    globalThis.console.log("WARNING:", ...args);
};

//
// Director AST element constructors.
//

const DIR_UNDEF = Object.freeze({kind: "value", type: "Null", value: undefined});
const DIR_TRUE = Object.freeze({kind: "value", type: "Boolean", value: true});
const DIR_FALSE = Object.freeze({kind: "value", type: "Boolean", value: false});
const DIR_ZERO = Object.freeze({kind: "value", type: "Number", value: 0, significand: 0, base: 10, exponent: 0});

const dir_constant = Object.freeze({
    "?": DIR_UNDEF,
    "True": DIR_TRUE,
    "False": DIR_FALSE,
    "Null": {kind: "value", type: "Type", value: "Null"},
    "Boolean": {kind: "value", type: "Type", value: "Boolean"},
    "Number": {kind: "value", type: "Type", value: "Number"},
    "Text": {kind: "value", type: "Type", value: "Text"},
    "Dict": {kind: "value", type: "Type", value: "Dict"},
    "List": {kind: "value", type: "Type", value: "List"},
    "Actor": {kind: "value", type: "Type", value: "Actor"},
    "Script": {kind: "value", type: "Type", value: "Script"},
    "Type": {kind: "value", type: "Type", value: "Type"}
});

const dir_literal = {
    "number": function literal_number(significand = 0, base = 10, exponent = 0) {
        if (!Number.isSafeInteger(significand)) {
            return DIR_UNDEF;
        }
        if (!Number.isSafeInteger(base) || (base <= 0)) {
            return DIR_UNDEF;
        }
        if (!Number.isSafeInteger(exponent)) {
            return DIR_UNDEF;
        }
        const value = significand * (base ** exponent);
        return {kind: "value", type: "Number", value, significand, base, exponent};
    },
    "text": function literal_text(value = "") {
        return {kind: "value", type: "Text", value};
    },
    "list": function literal_list(value = []) {
        // `value` is a sequence of Director values.
        return {kind: "value", type: "List", value};
    },
    "dict": function literal_dict(value = []) {
        // `value` is a sequence of `{key, value}` Objects
        // where `key` and `value` are Director values.
        return {kind: "value", type: "Dict", value};
    }
};

function dir_actor(address) {
    return {kind: "value", type: "Actor", address};
}

const dir_script = {
    "block": function script_block(block = []) {
        return {kind: "value", type: "Script", value: block};
    },
    "nothing": function script_nothing() {
        return {kind: "statement", type: "Script", value: "nothing"};
    },
    "let": function script_let(name, expr) {
        return {kind: "statement", type: "Script", value: "let", name, expr};
    },
    "send": function script_send(message, target) {
        return {kind: "statement", type: "Script", value: "send", message, target};
    },
    "become": function script_become(behavior, state) {
        const o = {kind: "statement", type: "Script", value: "become", behavior};
        if (state !== undefined) {
            o.state = state;
        }
        return o;
    },
    "if/else": function script_if(condition, consequence, alternative = dir_script.block()) {
        return {kind: "statement", type: "Script", value: "if/else", condition, consequence, alternative};
    },
    "commit": function script_commit() {
        return {kind: "statement", type: "Script", value: "commit"};
    },
    "abort": function script_abort(expr) {
        return {kind: "statement", type: "Script", value: "abort", expr};
    },
    "do": function script_do(expr) {
        return {kind: "statement", type: "Script", value: "do", expr};
    }
};

const dir_expression = {
    "create": function expr_create(behavior, state) {
        const o = {kind: "expression", type: "Actor", value: "create", behavior};
        if (state !== undefined) {
            o.state = state;
        }
        return o;
    },
    "self": function expr_self() {
        return {kind: "expression", type: "Actor", value: "@@"};
    },
    "message": function expr_message() {
        return {kind: "expression", type: "Dict", value: "@"};
    },
    "list": function expr_list(elements = []) {
        return {kind: "expression", type: "List", value: "list", elements};
    },
    "dict": function expr_dict(bindings = []) {
        return {kind: "expression", type: "Dict", value: "dict", bindings};
    },
    "index": function expr_index(sequence, index) {
        return {kind: "expression", type: "Any", value: "index", sequence, index};
    },
    "operation": function expr_operation(operator, ...exprs) {
        return {kind: "expression", type: "Any", value: "operation", operator, exprs};
    },
    "variable": function expr_variable(name) {
        return {kind: "expression", type: "Any", value: "variable", name};
    }
};

//
// Stand-alone operations on Director data.
//

function equal_op(witness, arg) {
    if (witness?.kind !== "value" || arg?.kind !== "value") {
        return DIR_FALSE;  // Director values required
    }
    if (witness === arg) {
        return DIR_TRUE;  // shortcut for identical objects
    }
    if (dir_constant[witness.type]?.type !== "Type"
    || witness.type !== arg.type) {
        return DIR_FALSE;  // Director type mismatch
    }
    if (witness.type === "Actor") {
        if (witness.address === arg.address) {
            return DIR_TRUE;
        }
    } else {
        if (witness.value === arg.value) {
            return DIR_TRUE;  // shortcut for identical values
        }
        if (witness.type === "List") {
            const n = witness.value.length;
            for (i = 0; i < n; ++i) {
                w_value = witness.value[i];
                a_value = arg.value[i];
                if (equal_op(w_value, a_value) !== DIR_TRUE) {
                    return DIR_FALSE;
                }
            }
            return DIR_TRUE;
        }
        if (witness.type === "Dict") {
            w_keys = keys_op(witness);
            a_keys = keys_op(arg);
            if (w_keys.value.length !== a_keys.value.length) {
                return DIR_FALSE;
            }
            for (const key of w_keys.value) {
                w_value = index_op(witness, key);
                a_value = index_op(arg, key);
                if (equal_op(w_value, a_value) !== DIR_TRUE) {
                    return DIR_FALSE;
                }
            }
            return DIR_TRUE;
        }
        // FIXME: add "Script" structural equality
    }
    return DIR_FALSE;
}

function neg_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = -num.value;
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function floor_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = Math.floor(num.value);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function trunc_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = num.value < 0
        ? Math.ceil(num.value)
        : Math.floor(num.value);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function ceil_op(num) {
    if (num?.kind !== "value" || num?.type !== "Number") {
        return DIR_UNDEF;
    }
    const value = Math.ceil(num.value);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function min_op(...nums) {
    const args = nums.map((v) =>
        v?.kind === "value" && v.type === "Number"
        ? v.value
        : undefined
    );
    const value = Math.min(...args);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function max_op(...nums) {
    const args = nums.map((v) =>
        v?.kind === "value" && v.type === "Number"
        ? v.value
        : undefined
    );
    const value = Math.max(...args);
    if (Number.isSafeInteger(value)) {
        return dir_literal.number(value);
    }
    return DIR_UNDEF;
}

function index_op(seq, key) {
    if (seq?.kind !== "value" || key?.kind !== "value") {
        warn("'value' required.", seq, key);
        return DIR_UNDEF;
    }
    if (seq.type === "Dict") {
        for (const binding of seq.value) {
            if (equal_op(key, binding.key) === DIR_TRUE) {
                return binding.value;
            }
        }
        return DIR_UNDEF;
    }
    if (key.type !== "Number" || key.value < 0
    || !Number.isSafeInteger(key.value)) {
        warn("Natural index required.", key);
        return DIR_UNDEF;
    }
    if (seq.type === "List") {
        return seq.value[key.value];
    }
    if (seq.type === "Text") {
        // FIXME: handle surrogate pairs
        const code = seq.value.charCodeAt(key.value);
        return dir_literal.number(code);
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

function index_of_op(seq, value) {
    if (seq?.kind !== "value" || value?.kind !== "value") {
        warn("'value' required.", seq, value);
        return DIR_UNDEF;
    }
    if (seq.type === "Dict") {
        const i = seq.value.findIndex(
            (binding) => equal_op(binding.value, value) === DIR_TRUE
        );
        if (i >= 0) {
            // FIXME: check `seq.value[i].value === DIR_UNDEF`
            const key = seq.value[i].key;
            const confirm = index_op(seq, key);
            if (confirm !== DIR_UNDEF
            && equal_op(confirm, value) === DIR_TRUE) {
                return key;
            }
        }
        return DIR_UNDEF;
    }
    if (seq.type === "List") {
        const i = seq.value.findIndex(
            (element) => equal_op(element, value) === DIR_TRUE
        );
        if (i >= 0) {
            return dir_literal.number(i);
        }
        return DIR_UNDEF;
    }
    if (seq.type === "Text") {
        if (value.type !== "Number" || value.value < 0
        || !Number.isSafeInteger(value.value)) {
            warn("Codepoint required.", key);
            return DIR_UNDEF;
        }
        const key = String.fromCodePoint(value.value)
        const i = seq.value.indexOf(key);
        if (i >= 0) {
            return dir_literal.number(i);
        }
        return DIR_UNDEF;
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

function join_op(...seqs) {
    if (seqs.length === 0) {
        warn("join of nothing.");
        return dir_literal["?"];
    }
    if (seqs.length === 1) {
        return seqs[0];
    }
    const seq_type = seqs[0].type;
    if (seq_type === "Dict") {
        const value = [];
        for (const arg of seqs) {
            if (seq_type !== arg.type) {
                warn("join type mismatch.", seq_type, arg.type);
                return dir_literal["?"];
            }
            value.push(...arg.value);
        }
        return dir_literal.dict(value);
    }
    if (seq_type === "List") {
        const value = [];
        for (const arg of seqs) {
            if (seq_type !== arg.type) {
                warn("join type mismatch.", seq_type, arg.type);
                return dir_literal["?"];
            }
            value.push(...arg.value);
        }
        return dir_literal.list(value);
    }
    if (seq_type === "Text") {
        let value = "";
        for (const arg of seqs) {
            if (seq_type !== arg.type) {
                warn("join type mismatch.", seq_type, arg.type);
                return dir_literal["?"];
            }
            value = value.concat(arg.value);
        }
        return dir_literal.text(value);
    }
    warn("Sequences required.", seqs);
    return DIR_UNDEF;
}

function members_op(dict) {
    if (dict?.kind !== "value" || dict?.type !== "Dict") {
        warn("Dict value required.", dict);
        return DIR_UNDEF;
    }
    const value = dict.value.map((binding) => dir_literal.dict([binding]));
    return dir_literal.list(value);
}

function value_in_array(a, v) {
    const i = a.findIndex(
        (e) => equal_op(e, v) === DIR_TRUE
    );
    return i >= 0;
}
function prune_op(dict) {
    if (dict?.kind !== "value" || dict?.type !== "Dict") {
        warn("Dict value required.", dict);
        return DIR_UNDEF;
    }
    const value = [];
    const included = [];
    const excluded = [];
    for (const binding of dict.value) {
        const key = binding.key;
        if (!value_in_array(included, key)
        && !value_in_array(excluded, key)) {
            if (binding.value === DIR_UNDEF) {
                excluded.push(key);
            } else {
                included.push(key);
                value.push(binding);
            }
        }
    }
    return dir_literal.dict(value);
}

function keys_op(dict) {
    dict = prune_op(dict);
    if (dict === DIR_UNDEF) {
        return DIR_UNDEF;
    }
    const value = dict.value.map((binding) => binding.key);
    return dir_literal.list(value);
}

function length_op(seq) {
    if (seq?.kind !== "value") {
        warn("'value' required.", seq);
        return DIR_UNDEF;
    }
    if (seq.type === "Dict" || seq.type === "List" || seq.type === "Text") {
        const n = seq.value.length;
        return dir_literal.number(n);
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

function slice_op(seq, from = 0, upto = undefined) {
    const len = length_op(seq);
    if (len === DIR_UNDEF) {
        return DIR_UNDEF;
    }
    if (upto === undefined) {
        upto = len.value;
    }
    // FIXME: additional range checks here...
    if (seq.type === "Dict") {
        const value = seq.value.slice(from, upto);
        return dir_literal.dict(value);
    }
    if (seq.type === "List") {
        const value = seq.value.slice(from, upto);
        return dir_literal.list(value);
    }
    if (seq.type === "Text") {
        const value = seq.value.slice(from, upto);
        return dir_literal.text(value);
    }
    warn("Sequence required.", seq);
    return DIR_UNDEF;
}

if (import.meta.main) {
    log = function log(...args) {
        globalThis.console.log(...args);
    };

    // test suite goes here...
}

export default Object.freeze({
    "UNDEF": DIR_UNDEF,
    "TRUE": DIR_TRUE,
    "FALSE": DIR_FALSE,
    "constant": dir_constant,
    "literal": dir_literal,
    "actor": dir_actor,
    "script": dir_script,
    "expression": dir_expression,
    equal_op,
    neg_op,
    floor_op,
    trunc_op,
    ceil_op,
    min_op,
    max_op,
    index_op,
    index_of_op,
    join_op,
    members_op,
    prune_op,
    keys_op,
    length_op,
    slice_op,
    "ZERO": DIR_ZERO
});
