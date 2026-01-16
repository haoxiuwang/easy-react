export default function createRoot(app){    
    return {
        render(root_component){
            const node = root_component.render()
            app.innerHTML = ""
            app.appendChild(node)
        }
    }
}