// -------------------- Mini React --------------------
let CURRENT_COMPONENT = null;

// 辅助函数：确保所有节点都有统一的结构以便 diff
function wrapChild(child) {
  if (child instanceof VElement || child instanceof Component) return child;
  return { tag: "TEXT_NODE", text: String(child), dom: null };
}

// -------------------- createElement --------------------

function createElement(tag, props, ...children) {
  props = props || {};

  // 如果 props.children 存在，优先使用它
  if ('children' in props) {
    children = props.children;
    delete props.children;
  }

  // 扁平化 children
  let normalizedChildren = [];
  if (children != null) {
    normalizedChildren = [].concat(...children) // flatten
      .filter(c => c != null)
      .map(wrapChild);
  }

  // 根据 tag 类型创建 VElement 或 Component
  if (typeof tag === "string") {
    return new VElement(tag, props, normalizedChildren);
  } else {
    return new Component(tag, props, normalizedChildren);
  }
}
const React = {createElement}
// -------------------- Virtual Element --------------------
class VElement {
  constructor(tag, props, children) {
    this.tag = tag;
    this.props = props;
    this.children = children;
    this.dom = null;
  }

  render() {
    const el = document.createElement(this.tag);
    this.dom = el;

    // 1. 处理 Props
    for (let key in this.props) {
      if (key.startsWith('on') && typeof this.props[key] === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), this.props[key]);
      } else if (key !== 'children' && key !== 'ref') {
        el[key] = this.props[key];
      }
    }

    if (this.props.ref) this.props.ref.current = el;

    // 2. 渲染 Children
    this.children.forEach(child => {
      const node = child.render ? child.render() : document.createTextNode(child.text);
      if (!child.render) child.dom = node; // 记录文本节点的 DOM
      el.appendChild(node);
    });

    return el;
  }

  patch(newVNode) {
    const el = this.dom;
    if (!el) return newVNode.render();

    // 类型不同直接替换
    if (this.tag !== newVNode.tag) {
      const newEl = newVNode.render();
      el.replaceWith(newEl);
      return newEl;
    }

    newVNode.dom = el;

    // Props Diff
    const oldProps = this.props;
    const newProps = newVNode.props;
    for (let key in { ...oldProps, ...newProps }) {
      if (key === 'children') continue;
      if (key.startsWith('on')) {
        if (oldProps[key] !== newProps[key]) {
          const eventName = key.slice(2).toLowerCase();
          if (oldProps[key]) el.removeEventListener(eventName, oldProps[key]);
          if (newProps[key]) el.addEventListener(eventName, newProps[key]);
        }
      } else {
        if (newProps[key] === undefined) {
          el.removeAttribute(key);
        } else if (oldProps[key] !== newProps[key]) {
          el[key] = newProps[key];
        }
      }
    }

    // Children Diff (Simple Length-based)
    const oldChildren = this.children;
    const newChildren = newVNode.children;
    const maxLen = Math.max(oldChildren.length, newChildren.length);

    for (let i = 0; i < maxLen; i++) {
      const oldChild = oldChildren[i];
      const newChild = newChildren[i];

      if (!oldChild) {
        // 新增
        const node = newChild.render ? newChild.render() : document.createTextNode(newChild.text);
        if (!newChild.render) newChild.dom = node;
        el.appendChild(node);
      } else if (!newChild) {
        // 删除
        const nodeToRemove = oldChild.render ? oldChild.dom : oldChild.dom;
        if (nodeToRemove) el.removeChild(nodeToRemove);
      } else if (oldChild.tag !== newChild.tag) {
        // 替换
        const newNode = newChild.render ? newChild.render() : document.createTextNode(newChild.text);
        if (!newChild.render) newChild.dom = newNode;
        el.replaceChild(newNode, oldChild.dom);
      } else if (oldChild.render) {
        // 组件或 VElement 递归 patch
        oldChild.patch(newChild);
      } else if (oldChild.text !== newChild.text) {
        // 文本更新
        oldChild.dom.textContent = newChild.text;
        newChild.dom = oldChild.dom;
      } else {
        // 节点相同，保留引用
        newChild.dom = oldChild.dom;
      }
    }
    return el;
  }
}

// -------------------- Component --------------------
class Component {
  constructor(fn, props, children) {
    this.fn = fn;
    this.props = { ...props, children };
    this.tag = fn; // 使用函数引用作为组件标识
    this.states = [];
    this.stateIndex = 0;
    this.effects = [];
    this.effectIndex = 0;
    this.memos = []; // 用于 useRef
    this.memoIndex = 0;
    this.childVNode = null;
    this.dom = null;
  }

  render() {
    this.stateIndex = 0;
    this.effectIndex = 0;
    this.memoIndex = 0;

    CURRENT_COMPONENT = this;
    const newChildVNode = wrapChild(this.fn(this.props));
    
    let node;
    if (this.childVNode) {
      // 如果已经渲染过，执行 patch
      node = this.childVNode.patch(newChildVNode);
    } else {
      // 首次渲染
      node = newChildVNode.render ? newChildVNode.render() : document.createTextNode(newChildVNode.text);
      if (!newChildVNode.render) newChildVNode.dom = node;
    }

    this.childVNode = newChildVNode;
    this.dom = node;

    // 执行 useEffect
    setTimeout(() => {
      this.effects.forEach((eff, i) => {
        const [fn, , cleanup, hasChanged] = eff;
        if (hasChanged) {
          if (cleanup) cleanup();
          const newCleanup = fn();
          this.effects[i][2] = newCleanup;
          this.effects[i][3] = false; // 重置标记
        }
      });
    }, 0);

    return node;
  }

  patch(newComponent) {
    // 将旧组件的 Hooks 状态转移到新实例上，实现持久化
    newComponent.states = this.states;
    newComponent.effects = this.effects;
    newComponent.memos = this.memos;
    newComponent.childVNode = this.childVNode;
    newComponent.dom = this.dom;
    return newComponent.render();
  }

  refresh() {
    if (!this.dom || !this.dom.parentNode) return;
    this.render();
  }
}

// -------------------- Hooks --------------------
export function useState(initial) {
  const comp = CURRENT_COMPONENT;
  const idx = comp.stateIndex++;
  if (comp.states[idx] === undefined) comp.states[idx] = initial;

  const setState = (newValue) => {
    const currentVal = comp.states[idx];
    const nextVal = typeof newValue === 'function' ? newValue(currentVal) : newValue;
    if (nextVal === currentVal) return;
    comp.states[idx] = nextVal;
    comp.refresh();
  };

  return [comp.states[idx], setState];
}

/* A simple implementation
function useRef(initial){
    return useState({current:initial})[0]
}
*/

export function useRef(initial) {
  const comp = CURRENT_COMPONENT;
  const idx = comp.memoIndex++;
  if (comp.memos[idx] === undefined) {
    comp.memos[idx] = { current: initial };
  }
  return comp.memos[idx];
}

export function useEffect(fn, deps) {
  const comp = CURRENT_COMPONENT;
  const idx = comp.effectIndex++;
  const prev = comp.effects[idx];
  
  let hasChanged = true;
  if (prev && deps) {
    const prevDeps = prev[1];
    hasChanged = deps.some((d, i) => d !== prevDeps[i]);
  }

  if (!prev) {
    comp.effects[idx] = [fn, deps, null, true];
  } else {
    comp.effects[idx] = [fn, deps, prev[2], hasChanged];
  }
}
export function useMemo(factory, deps) {
  const comp = CURRENT_COMPONENT;
  const idx = comp.memoIndex++;
  const prev = comp.memos[idx]; // 存储格式: [value, deps]

  if (prev) {
    const [prevValue, prevDeps] = prev;
    const hasChanged = deps.some((d, i) => d !== prevDeps[i]);
    if (!hasChanged) return prevValue;
  }

  const newValue = factory();
  comp.memos[idx] = [newValue, deps];
  return newValue;
}

export function useCallback(callback, deps) {
  // 直接复用 useMemo 的逻辑
  return useMemo(() => callback, deps);
}

export function useReducer(reducer, initialState) {
  const [state, setState] = useState(initialState);

  const dispatch = (action) => {
    // 调用 reducer 计算新状态，然后通过 setState 更新
    setState(prevState => reducer(prevState, action));
  };

  return [state, dispatch];
}

export function createContext(defaultValue) {
  const context = {
    value: defaultValue,
    subscribers: new Set(),
  };

  function Provider({ value, children }) {
    // 当 Provider 渲染时更新 context 值
    if (value !== context.value) {
      context.value = value;
      context.subscribers.forEach(fn => fn(value));
    }
    
    
    // Provider 应当返回 children（组件树）
    return children[0];
  }

  context.Provider = Provider;
  return context;
}

export function useContext(context) {
  const [state, setState] = useState(context.value);

  // 订阅 updates
  context.subscribers.add(setState);

  // ⚠️ 需要在组件卸载时清除订阅
  useEffect(() => {
    return () => {
      context.subscribers.delete(setState);
    };
  }, []);

  return state;
}
export function memo(Comp, compareFn = shallowEqual) {
  
  function Memoized(props) {
   
    // 存储在组件函数对象上
    Memoized._prevProps = Memoized._prevProps || null;
    Memoized._prevVNode = Memoized._prevVNode || null;

    if (Memoized._prevProps && compareFn(Memoized._prevProps, props)) {
      // props 没变 → 复用之前的 vnode
      console.log("prev...");
      
      return Memoized._prevVNode;
    }

    // props 变了 → 调用组件并保存结果
    const vnode = React.createElement(Comp,props);

    Memoized._prevProps = props;
    Memoized._prevVNode = vnode;

    return vnode;
  }

  Memoized.__isMemo = true;
  return Memoized;
}


// ======== shallowEqual（React 默认行为）========
function shallowEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object") return false;

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;

  for (let k of keysA) {
    if (a[k] !== b[k]) return false; // 浅比较
  }
  return true;
}


export default React