export default function createRoot(){
    let app = document.querySelector("#app")
    return {
        render(root_component){
            const node = root_component.render()
            app.innerHTML = ""
            app.appendChild(node.render())
        }
    }
}